"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

if (typeof window !== "undefined") {
  pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;
}

type NormalizedRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

type Highlight = {
  id: string;
  text: string;
  pageNumber: number;
  rects: NormalizedRect[];
};

type PdfTextItem = {
  text: string;
  bbox: NormalizedRect;
};

type PdfPageData = {
  pageNumber: number;
  items: PdfTextItem[];
  text: string;
};

type RelatedMatch = {
  id: string;
  pageNumber: number;
  snippet: string;
  bbox: NormalizedRect;
  score: number;
};

const apiBase = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:3001";
const pageWidth = 760;

export default function Home() {
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [numPages, setNumPages] = useState<number>(0);
  const [pdfData, setPdfData] = useState<PdfPageData[] | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [matches, setMatches] = useState<RelatedMatch[]>([]);
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);
  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const activeMatch = useMemo(
    () => matches.find((match) => match.id === activeMatchId) ?? null,
    [matches, activeMatchId],
  );

  const extractPdfData = useCallback(async (file: File) => {
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjs.getDocument({ data: buffer });
    const pdf = await loadingTask.promise;
    const pages: PdfPageData[] = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const items: PdfTextItem[] = [];
      const textParts: string[] = [];

      textContent.items.forEach((item) => {
        if (!("str" in item)) {
          return;
        }

        const text = item.str.trim();
        if (!text) {
          return;
        }

        const transform = item.transform as number[];
        const x = transform[4];
        const y = transform[5];
        const width = item.width as number;
        const height = item.height as number;
        const yTop = viewport.height - y - height;
        const bbox: NormalizedRect = {
          x: x / viewport.width,
          y: yTop / viewport.height,
          w: width / viewport.width,
          h: height / viewport.height,
        };

        items.push({ text, bbox });
        textParts.push(text);
      });

      pages.push({
        pageNumber,
        items,
        text: textParts.join(" "),
      });
    }

    return pages;
  }, []);

  const handleFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) {
        return;
      }

      if (fileUrl) {
        URL.revokeObjectURL(fileUrl);
      }

      const url = URL.createObjectURL(file);
      setFileUrl(url);
      setFileName(file.name);
      setHighlights([]);
      setMatches([]);
      setActiveMatchId(null);
      setSearchMessage(null);
      setIsParsing(true);

      try {
        const pages = await extractPdfData(file);
        setPdfData(pages);
      } finally {
        setIsParsing(false);
      }
    },
    [extractPdfData, fileUrl],
  );

  const handleDocumentLoadSuccess = useCallback(
    ({ numPages: loadedPages }: { numPages: number }) => {
      setNumPages(loadedPages);
    },
    [],
  );

  const handleMouseUp = useCallback(
    (pageNumber: number) => () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) {
        return;
      }

      const text = selection.toString().trim();
      if (!text) {
        return;
      }

      const range = selection.getRangeAt(0);
      const pageElement = pageRefs.current[pageNumber];
      if (!pageElement) {
        return;
      }

      const pageRect = pageElement.getBoundingClientRect();
      const rects = Array.from(range.getClientRects())
        .map((rect) => ({
          x: (rect.left - pageRect.left) / pageRect.width,
          y: (rect.top - pageRect.top) / pageRect.height,
          w: rect.width / pageRect.width,
          h: rect.height / pageRect.height,
        }))
        .filter((rect) => rect.w > 0.002 && rect.h > 0.002);

      if (rects.length === 0) {
        return;
      }

      const id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

      setHighlights((prev) => [
        ...prev,
        {
          id,
          text,
          pageNumber,
          rects,
        },
      ]);
      selection.removeAllRanges();
    },
    [],
  );

  const handleFindRelated = useCallback(
    async (highlight: Highlight) => {
      if (!pdfData) {
        return;
      }

      setIsSearching(true);
      setSearchMessage(null);
      setMatches([]);
      setActiveMatchId(null);

      try {
        const response = await fetch(`${apiBase}/related`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            query: highlight.text,
            pages: pdfData.map((page) => ({
              pageNumber: page.pageNumber,
              items: page.items,
            })),
          }),
        });

        if (!response.ok) {
          const payload = await response.json().catch(() => null);
          throw new Error(payload?.message ?? "Search failed");
        }

        const data = (await response.json()) as { matches: RelatedMatch[] };
        setMatches(data.matches);
        if (data.matches.length === 0) {
          setSearchMessage("No related matches found.");
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unable to search";
        setSearchMessage(message);
      } finally {
        setIsSearching(false);
      }
    },
    [pdfData],
  );

  const handleJump = useCallback((match: RelatedMatch) => {
    setActiveMatchId(match.id);
    const node = pageRefs.current[match.pageNumber];
    if (node) {
      node.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, []);

  const overlayForPage = useMemo(() => {
    const overlays: Record<number, Highlight[]> = {};
    highlights.forEach((highlight) => {
      overlays[highlight.pageNumber] ??= [];
      overlays[highlight.pageNumber].push(highlight);
    });
    return overlays;
  }, [highlights]);

  const noPdfLoaded = !fileUrl;

  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-900">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-5">
        <div>
          <h1 className="text-lg font-semibold">PDF Highlight + Related Search</h1>
          <p className="mt-1 text-sm text-slate-500">
            Select text to create highlights, then search for related passages.
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-slate-900 px-4 py-2 text-sm text-white">
          <input
            className="hidden"
            type="file"
            accept="application/pdf"
            onChange={handleFileChange}
          />
          <span>{fileName ? "Change PDF" : "Upload PDF"}</span>
        </label>
      </header>

      <div className="flex flex-1 min-h-0">
        <section className="flex-1 min-w-0 bg-slate-100">
          {noPdfLoaded ? (
            <div className="py-16 text-center text-slate-500">
              Upload a PDF to start highlighting and searching.
            </div>
          ) : (
            <div className="h-full overflow-auto p-6">
              {isParsing && (
                <div className="mb-3 text-sm text-blue-600">
                  Parsing PDF text...
                </div>
              )}
              <Document
                file={fileUrl}
                onLoadSuccess={handleDocumentLoadSuccess}
                loading={
                  <div className="mb-3 text-sm text-blue-600">
                    Loading PDF...
                  </div>
                }
              >
                {Array.from({ length: numPages }, (_, index) => {
                  const pageNumber = index + 1;
                  const pageHighlights = overlayForPage[pageNumber] ?? [];

                  return (
                    <div
                      key={`page-${pageNumber}`}
                      className="relative mx-auto mb-7 w-fit rounded-md bg-white shadow-[0_12px_30px_rgba(15,23,42,0.12)]"
                      ref={(node) => {
                        pageRefs.current[pageNumber] = node;
                      }}
                      onMouseUp={handleMouseUp(pageNumber)}
                    >
                      <Page
                        pageNumber={pageNumber}
                        width={pageWidth}
                        renderAnnotationLayer={false}
                        renderTextLayer
                        className="block"
                      />
                      <div className="pointer-events-none absolute inset-0">
                        {pageHighlights.map((highlight) =>
                          highlight.rects.map((rect, rectIndex) => (
                            <div
                              key={`${highlight.id}-${rectIndex}`}
                              className="absolute rounded-sm bg-amber-300/60"
                              style={{
                                left: `${rect.x * 100}%`,
                                top: `${rect.y * 100}%`,
                                width: `${rect.w * 100}%`,
                                height: `${rect.h * 100}%`,
                              }}
                            />
                          )),
                        )}
                        {activeMatch &&
                          activeMatch.pageNumber === pageNumber && (
                            <div
                              className="absolute rounded-sm border-2 border-blue-600 bg-blue-600/20"
                              style={{
                                left: `${activeMatch.bbox.x * 100}%`,
                                top: `${activeMatch.bbox.y * 100}%`,
                                width: `${activeMatch.bbox.w * 100}%`,
                                height: `${activeMatch.bbox.h * 100}%`,
                              }}
                            />
                          )}
                      </div>
                    </div>
                  );
                })}
              </Document>
            </div>
          )}
        </section>

        <aside className="w-80 overflow-auto border-l border-slate-200 bg-white">
          <div className="border-b border-slate-100 p-5">
            <h2 className="mb-3 text-base font-semibold">Highlights</h2>
            {highlights.length === 0 ? (
              <p className="text-slate-400">No highlights yet.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {highlights.map((highlight) => (
                  <li
                    key={highlight.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>Page {highlight.pageNumber}</span>
                    </div>
                    <p className="my-2 text-sm text-slate-900">
                      {highlight.text}
                    </p>
                    <button
                      className="rounded-lg bg-slate-900 px-3 py-2 text-white"
                      type="button"
                      onClick={() => handleFindRelated(highlight)}
                    >
                      Find related
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-b border-slate-100 p-5">
            <h2 className="mb-3 text-base font-semibold">Related matches</h2>
            {isSearching ? (
              <div className="text-sm text-blue-600">Searching...</div>
            ) : matches.length === 0 ? (
              <p className="text-slate-400">
                {searchMessage ?? "Run a search to see matches."}
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {matches.map((match) => (
                  <li
                    key={match.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>Page {match.pageNumber}</span>
                      <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] text-indigo-700">
                        Score {match.score.toFixed(2)}
                      </span>
                    </div>
                    <p className="my-2 text-sm text-slate-900">
                      {match.snippet}
                    </p>
                    <button
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                      type="button"
                      onClick={() => handleJump(match)}
                    >
                      Jump
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
