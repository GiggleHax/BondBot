import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { SearchHit } from "@rakazo/contracts";
import { matchesSearchQuery, normalizeSpaceSearchQuery } from "@rakazo/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";

export type PaletteSearch = { hits: SearchHit[]; searching: boolean; error: string | null };

/** What the space's search finds for the palette's text, read once typing pauses. */
export function usePaletteSearch(search: string): PaletteSearch {
  const queries = useSpaceQueries();
  const q = normalizeSpaceSearchQuery(search);
  const [asked, setAsked] = useState("");
  useTimeout(() => setAsked(q), q === asked ? null : 200, q);
  const result = useQuery({
    ...queries.search.query.queryOptions({ input: { q: asked } }),
    enabled: asked !== "" && q !== "",
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
  const current = asked === q && !result.isPlaceholderData;
  const hits = q ? (result.data?.hits ?? []) : [];
  return {
    // Until the new text is answered, only rows that still match it stay.
    hits: current ? hits : hits.filter((hit) => matchesSearchQuery(q, hit.snippet, hit.title)),
    searching: q !== "" && !current && !(asked === q && result.isError),
    error: asked === q && q && result.isError ? errorText(result.error) : null,
  };
}
