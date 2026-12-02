import type { Citation, OrganizedDocument } from '../../../../../contracts/types';

export interface DocumentTarget {
  documentId: string;
  part: number;
  piece: number;
  citation: Citation;
}

// Navigation only: evidence and exported citations continue to identify raw sources.
export function locateCitation(
  documents: OrganizedDocument[],
  citation: Citation,
): DocumentTarget | null {
  if (!citation.quote || citation.block_id === 'image') return null;
  const matches: DocumentTarget[] = [];
  documents.forEach((document) =>
    document.parts.forEach((part, p) => {
      if (part.transcribed) return;
      part.pieces.forEach((piece, i) => {
        if (
          piece.citation.source_id === citation.source_id &&
          piece.citation.block_id === citation.block_id &&
          piece.text.includes(citation.quote)
        ) {
          matches.push({ documentId: document.id, part: p, piece: i, citation });
        }
      });
    }),
  );
  return matches.length === 1 ? matches[0] : null;
}
