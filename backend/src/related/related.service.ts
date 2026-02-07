import { Injectable } from '@nestjs/common';
import {
  BBox,
  PdfPagePayload,
  RelatedMatch,
  RelatedRequest,
} from './related.dto';

type Chunk = {
  pageNumber: number;
  text: string;
  bbox: BBox;
};

@Injectable()
export class RelatedService {
  findRelated(payload: RelatedRequest): RelatedMatch[] {
    const query = payload.query.trim();
    const queryTokens = this.tokenize(query);
    const chunks = this.buildChunks(payload.pages);

    if (chunks.length === 0 || queryTokens.length === 0) {
      return [];
    }

    const scored = chunks
      .map((chunk) => {
        const score = this.scoreChunk(queryTokens, chunk.text, query);
        return {
          chunk,
          score,
        };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);

    return scored.map((entry, index) => ({
      id: `${entry.chunk.pageNumber}-${index}`,
      pageNumber: entry.chunk.pageNumber,
      snippet: this.makeSnippet(entry.chunk.text, queryTokens),
      bbox: entry.chunk.bbox,
      score: Number(entry.score.toFixed(3)),
    }));
  }

  private buildChunks(pages: PdfPagePayload[]): Chunk[] {
    const chunks: Chunk[] = [];

    for (const page of pages) {
      let currentText = '';
      let itemsInChunk: { text: string; bbox: BBox }[] = [];

      for (const item of page.items) {
        const nextText = `${currentText} ${item.text}`.trim();
        currentText = nextText;
        itemsInChunk.push(item);

        if (currentText.length >= 240) {
          chunks.push(this.toChunk(page.pageNumber, currentText, itemsInChunk));
          currentText = '';
          itemsInChunk = [];
        }
      }

      if (currentText.length > 0) {
        chunks.push(this.toChunk(page.pageNumber, currentText, itemsInChunk));
      }
    }

    return chunks;
  }

  private toChunk(
    pageNumber: number,
    text: string,
    items: { text: string; bbox: BBox }[],
  ): Chunk {
    const bbox = items.reduce<BBox>(
      (acc, item) => ({
        x: Math.min(acc.x, item.bbox.x),
        y: Math.min(acc.y, item.bbox.y),
        w: Math.max(acc.w, item.bbox.x + item.bbox.w),
        h: Math.max(acc.h, item.bbox.y + item.bbox.h),
      }),
      { x: Number.POSITIVE_INFINITY, y: Number.POSITIVE_INFINITY, w: 0, h: 0 },
    );

    const normalizedBox: BBox = {
      x: Number.isFinite(bbox.x) ? bbox.x : 0,
      y: Number.isFinite(bbox.y) ? bbox.y : 0,
      w: Number.isFinite(bbox.w) ? bbox.w - bbox.x : 0,
      h: Number.isFinite(bbox.h) ? bbox.h - bbox.y : 0,
    };

    return {
      pageNumber,
      text: text.trim(),
      bbox: normalizedBox,
    };
  }

  private tokenize(value: string): string[] {
    return value
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length > 2);
  }

  private scoreChunk(queryTokens: string[], chunkText: string, query: string): number {
    const chunkTokens = this.tokenize(chunkText);
    if (chunkTokens.length === 0) {
      return 0;
    }

    const chunkTokenSet = new Set(chunkTokens);
    const matches = queryTokens.filter((token) => chunkTokenSet.has(token));
    const jaccard =
      matches.length /
      (chunkTokenSet.size + queryTokens.length - matches.length);

    const queryLower = query.toLowerCase();
    const chunkLower = chunkText.toLowerCase();
    const substringBoost = chunkLower.includes(queryLower) ? 0.35 : 0;

    return Math.min(1, jaccard + substringBoost);
  }

  private makeSnippet(text: string, queryTokens: string[]): string {
    const lower = text.toLowerCase();
    const hit = queryTokens.find((token) => lower.includes(token));
    if (!hit) {
      return text.slice(0, 160).trim();
    }

    const index = lower.indexOf(hit);
    const start = Math.max(0, index - 50);
    const end = Math.min(text.length, index + 110);
    const prefix = start > 0 ? '...' : '';
    const suffix = end < text.length ? '...' : '';

    return `${prefix}${text.slice(start, end).trim()}${suffix}`;
  }
}
