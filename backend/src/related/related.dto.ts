export type BBox = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export type PdfTextItem = {
  text: string;
  bbox: BBox;
};

export type PdfPagePayload = {
  pageNumber: number;
  items: PdfTextItem[];
};

export type RelatedRequest = {
  query: string;
  pages: PdfPagePayload[];
};

export type RelatedMatch = {
  id: string;
  pageNumber: number;
  snippet: string;
  bbox: BBox;
  score: number;
};

export type RelatedResponse = {
  matches: RelatedMatch[];
};
