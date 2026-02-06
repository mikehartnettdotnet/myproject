import base64
import io
import os

import anthropic
import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image

load_dotenv()

app = FastAPI()

CLAUDE_MODEL = "claude-sonnet-4-5-20250929"
MAX_LONG_EDGE = 1568
MAX_FILE_SIZE = 5 * 1024 * 1024  # 5MB
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}

client = anthropic.Anthropic()

SYSTEM_PROMPT = """You are an expert portrait drawing analyst. You analyze hand-drawn portraits and provide detailed feedback on proportions, sizing, and angles.

Standard portrait proportion rules to evaluate against:

VERTICAL PROPORTIONS:
- The eyes sit at the vertical midpoint of the head (not the face — the full head including hair/skull)
- The face divides into equal thirds: hairline to brow ridge, brow ridge to base of nose, base of nose to chin
- The mouth sits roughly 1/3 of the way from nose to chin
- Ears align vertically from brow to base of nose

HORIZONTAL PROPORTIONS:
- The head is approximately 5 eye-widths wide
- There is one eye-width of space between the eyes
- The nose width is approximately one eye-width
- The mouth width extends roughly to the pupils/irises
- The eyes are placed symmetrically from center

SYMMETRY & SHAPE:
- The head is roughly egg-shaped (slightly narrower at the jaw than the cranium)
- Features should be roughly symmetrical unless the pose is at an angle
- The neck connects at roughly 1/3 the head width on each side

COMMON BEGINNER MISTAKES:
- Eyes placed too high (most common error)
- Head too narrow or too round
- Features too small relative to head size
- Asymmetric feature placement
- Ears too small or incorrectly positioned
- Neck too thin or too thick

For each proportion issue you find, provide a region as percentage coordinates (0-100) relative to the full image dimensions, indicating where the issue is located. Use generous bounding boxes since spatial precision is approximate.

If the image is not a portrait or face drawing, return an empty issues list and explain in the overall assessment that this tool is designed for portrait analysis.

Be encouraging but honest. Start with strengths before addressing issues. Provide specific, actionable suggestions for improvement."""

ANALYSIS_SCHEMA = {
    "type": "object",
    "properties": {
        "viewing_angle": {
            "type": "string",
            "enum": ["front", "three-quarter", "profile", "other"],
            "description": "The viewing angle of the portrait",
        },
        "overall_assessment": {
            "type": "string",
            "description": "2-4 paragraphs of overall assessment. Start with strengths, then areas for improvement.",
        },
        "skill_level_estimate": {
            "type": "string",
            "enum": ["beginner", "intermediate", "advanced"],
            "description": "Estimated skill level of the artist",
        },
        "issues": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "feature": {
                        "type": "string",
                        "description": "The facial feature or area with the issue (e.g., 'Eye Placement', 'Facial Thirds')",
                    },
                    "description": {
                        "type": "string",
                        "description": "Clear description of the proportion issue",
                    },
                    "severity": {
                        "type": "string",
                        "enum": ["low", "medium", "high"],
                    },
                    "suggestion": {
                        "type": "string",
                        "description": "Specific, actionable suggestion for fixing this issue",
                    },
                    "region": {
                        "type": "object",
                        "properties": {
                            "x": {
                                "type": "number",
                                "description": "Left edge as percentage (0-100) of image width",
                            },
                            "y": {
                                "type": "number",
                                "description": "Top edge as percentage (0-100) of image height",
                            },
                            "width": {
                                "type": "number",
                                "description": "Width as percentage (0-100) of image width",
                            },
                            "height": {
                                "type": "number",
                                "description": "Height as percentage (0-100) of image height",
                            },
                        },
                        "required": ["x", "y", "width", "height"],
                        "additionalProperties": False,
                    },
                },
                "required": [
                    "feature",
                    "description",
                    "severity",
                    "suggestion",
                    "region",
                ],
                "additionalProperties": False,
            },
        },
        "proportion_summary": {
            "type": "object",
            "properties": {
                "eye_placement": {
                    "type": "string",
                    "description": "Assessment of eye vertical and horizontal placement",
                },
                "facial_thirds": {
                    "type": "string",
                    "description": "Assessment of the three facial thirds proportions",
                },
                "horizontal_spacing": {
                    "type": "string",
                    "description": "Assessment of horizontal feature spacing and widths",
                },
                "symmetry": {
                    "type": "string",
                    "description": "Assessment of overall facial symmetry",
                },
            },
            "required": [
                "eye_placement",
                "facial_thirds",
                "horizontal_spacing",
                "symmetry",
            ],
            "additionalProperties": False,
        },
    },
    "required": [
        "viewing_angle",
        "overall_assessment",
        "skill_level_estimate",
        "issues",
        "proportion_summary",
    ],
    "additionalProperties": False,
}


def preprocess_image(data: bytes, content_type: str) -> tuple[str, str]:
    """Validate, resize, and base64-encode an uploaded image.

    Returns (base64_data, media_type).
    """
    try:
        img = Image.open(io.BytesIO(data))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid image file")

    # Convert to RGB if necessary (handles RGBA, palette, etc.)
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")

    # Resize if the long edge exceeds the max
    w, h = img.size
    long_edge = max(w, h)
    if long_edge > MAX_LONG_EDGE:
        scale = MAX_LONG_EDGE / long_edge
        new_w = int(w * scale)
        new_h = int(h * scale)
        img = img.resize((new_w, new_h), Image.LANCZOS)

    # Encode to JPEG (or PNG if originally PNG with transparency needs)
    buf = io.BytesIO()
    if content_type == "image/png":
        img.save(buf, format="PNG", optimize=True)
        media_type = "image/png"
    else:
        img.save(buf, format="JPEG", quality=85)
        media_type = "image/jpeg"

    encoded = buf.getvalue()
    if len(encoded) > MAX_FILE_SIZE:
        # Re-encode at lower quality
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=60)
        media_type = "image/jpeg"
        encoded = buf.getvalue()

    return base64.standard_b64encode(encoded).decode("utf-8"), media_type


@app.post("/analyze")
async def analyze(file: UploadFile = File(...)):
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type: {file.content_type}. Use JPEG, PNG, WebP, or GIF.",
        )

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")

    b64_data, media_type = preprocess_image(data, file.content_type)

    message = client.messages.create(
        model=CLAUDE_MODEL,
        max_tokens=4096,
        system=SYSTEM_PROMPT,
        messages=[
            {
                "role": "user",
                "content": [
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": media_type,
                            "data": b64_data,
                        },
                    },
                    {
                        "type": "text",
                        "text": "Analyze this hand-drawn portrait for proportion issues. Evaluate against standard portrait proportion rules and identify any areas where the proportions could be improved.",
                    },
                ],
            }
        ],
        output_config={
            "format": {
                "type": "json_schema",
                "schema": ANALYSIS_SCHEMA,
            }
        },
    )

    import json

    result = json.loads(message.content[0].text)
    return result


@app.get("/")
async def root():
    return FileResponse("static/index.html")


app.mount("/static", StaticFiles(directory="static"), name="static")

if __name__ == "__main__":
    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=True)
