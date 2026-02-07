# PDF Highlight + Related Search

This repo contains a Next.js frontend and a NestJS backend for highlighting text
in a PDF, finding related text, and jumping to matched locations.

## Run locally

### Backend

```bash
cd backend
npm install
npm run start
```

The API listens on `http://localhost:3001`.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

The UI runs on `http://localhost:3000`.

Optional: set `NEXT_PUBLIC_API_BASE` to point to a different backend URL.

## How related results are computed

The frontend extracts PDF text items and normalized bounding boxes using
`pdfjs-dist`. It sends the highlighted text and the per-page text items to the
backend. The backend chunks text items into short passages, scores each passage
against the highlight using token overlap plus a substring boost, and returns
the top ranked matches with a confidence score.

## How matches are located and rendered

For each highlight or related match, the frontend stores normalized rectangles
(`x`, `y`, `w`, `h`) relative to the page size. The PDF pages are rendered by
`react-pdf`, and a transparent overlay layer draws rectangles in the right
position. Jumping scrolls the target page into view and displays a blue match
box.
