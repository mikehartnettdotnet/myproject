# Portrait Proportion Analyzer

A web app that analyzes hand-drawn portraits using Claude's vision API and provides feedback on proportion, sizing, and angle issues. Upload a drawing and get visual overlay annotations on the image plus a detailed text report.

## Features

- Drag-and-drop image upload (JPEG, PNG, WebP, GIF)
- AI-powered analysis against standard portrait proportion rules (facial thirds, eye placement, horizontal spacing, symmetry)
- Color-coded severity overlays drawn on a canvas (red = high, amber = medium, blue = low)
- Interactive linking between canvas regions and issue cards (click either to highlight both)
- Hover tooltips on canvas overlays
- Proportion summary and overall assessment with skill level estimate

## Setup

1. Install dependencies:
   ```
   pip install -r requirements.txt
   ```

2. Create a `.env` file with your Anthropic API key:
   ```
   ANTHROPIC_API_KEY=your-api-key-here
   ```

3. Run the server:
   ```
   python app.py
   ```

4. Open http://localhost:8000

## Tech Stack

- **Backend**: Python, FastAPI, Pillow
- **Frontend**: Vanilla HTML/CSS/JS with Canvas API
- **AI**: Anthropic Claude API (Sonnet 4.5 with vision + structured outputs)
