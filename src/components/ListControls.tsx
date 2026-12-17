"use client";

/**
 * The shared List controls toolbar (#414): keyword search, facet filters,
 * `Sort by` and a result count above a list.
 *
 * Two modes share the same markup and `ListControlsSpec`:
 * - `url` (server-driven lists): the toolbar submits a GET/navigation to the
 *   page route, carrying the canonical query from `listControlsHref` plus any
 *   `hiddenInputs` the page needs to preserve.
 * - `controlled` (client-side lists): the caller owns the `ListControlsState`
 *   and receives every change through `onChange`.
 */

import { useEffect, useId, useState, type FormEvent } from "react";
import {
  listControlsHref,
  listControlsWith,
  setListFacet,
  type ListControlsSpec,
  type ListControlsState,
} from "@/lib/list-controls";

interface SharedProps<TSort extends string> {
  spec: ListControlsSpec<TSort>;
  /** The current state; in URL mode this is the state parsed from the URL. */
  value: ListControlsState<TSort>;
  resultCount: number;
  /** The unfiltered total; when present the count reads "Showing X of Y". */
  totalCount?: number;
  /** Singular result noun, e.g. "assessment"; defaults to "result". */
  resultNoun?: string;
  resultNounPlural?: string;
  /** An explicit result sentence; overrides the derived count copy. */
  resultText?: string;
  className?: string;
}

type UrlModeProps<TSort extends string> = SharedProps<TSort> & {
  mode: "url";
  /** The page route the GET/navigation lands on. */
  action: string;
  /** Extra query parameters the list must keep, e.g. a separate tab. */
  hiddenInputs?: readonly { name: string; value: string }[];
};

type ControlledModeProps<TSort extends string> = SharedProps<TSort> & {
  mode?: "controlled";
  onChange: (next: ListControlsState<TSort>) => void;
};

export type ListControlsProps<TSort extends string = string> =
  | UrlModeProps<TSort>
  | ControlledModeProps<TSort>;

function resultSentence(
  count: number,
  total: number | undefined,
  noun: string,
  plural: string,
): string {
  if (total !== undefined) {
    if (count === total) return `Showing all ${total} ${total === 1 ? noun : plural}`;
    return `Showing ${count} of ${total} ${plural}`;
  }
  return `${count} ${count === 1 ? noun : plural}`;
}

export function ListControls<TSort extends string>(props: ListControlsProps<TSort>) {
  const { spec, value, resultCount, totalCount, resultNoun, resultNounPlural, resultText, className } =
    props;
  const id = useId();
  const [keywordInput, setKeywordInput] = useState(value.keyword);
  const urlAction = props.mode === "url" ? props.action : undefined;
  const hiddenInputs = props.mode === "url" ? props.hiddenInputs : undefined;
  const onChange = props.mode === "url" ? undefined : props.onChange;

  // Keep the URL-mode input in step with the URL when the server render changes.
  useEffect(() => {
    setKeywordInput(value.keyword);
  }, [value.keyword]);

  const keyword = urlAction === undefined ? value.keyword : keywordInput;
  const keywordParam = spec.keywordParam ?? "q";
  const sortParam = spec.sortParam ?? "sort";
  const noun = resultNoun ?? "result";
  const plural = resultNounPlural ?? `${noun}s`;

  function commit(next: ListControlsState<TSort>): void {
    if (urlAction !== undefined) {
      if (typeof window !== "undefined") {
        window.location.assign(listControlsHref(urlAction, next, spec, hiddenInputs));
      }
      return;
    }
    onChange?.(next);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    commit({ ...value, keyword });
  }

  function handleKeyword(nextKeyword: string): void {
    if (urlAction !== undefined) {
      setKeywordInput(nextKeyword);
      return;
    }
    onChange?.({ ...value, keyword: nextKeyword });
  }

  function handleFacet(name: string, nextValue: string): void {
    const withFacet = setListFacet({ ...value, keyword }, name, nextValue);
    commit(withFacet);
  }

  function handleSort(nextSort: TSort): void {
    commit(listControlsWith({ ...value, keyword }, { sort: nextSort }));
  }

  const classes = className === undefined ? "list-controls" : `list-controls ${className}`;

  return (
    <form
      className={classes}
      role="search"
      aria-label={spec.controlLabel ?? "List controls"}
      method={urlAction === undefined ? undefined : "get"}
      action={urlAction}
      onSubmit={handleSubmit}
      data-list-controls
      data-list-controls-mode={urlAction === undefined ? "controlled" : "url"}
    >
      {hiddenInputs?.map((input) => (
        <input key={`${input.name}:${input.value}`} type="hidden" name={input.name} value={input.value} />
      ))}

      <div className="list-controls-field list-controls-keyword">
        <label className="label" htmlFor={`${id}-keyword`}>
          {spec.keywordLabel ?? "Keyword"}
        </label>
        <div className="list-controls-search">
          <input
            id={`${id}-keyword`}
            className="input"
            type="search"
            name={keywordParam}
            value={keyword}
            placeholder={spec.keywordPlaceholder}
            maxLength={spec.keywordMaxLength ?? 200}
            onChange={(event) => handleKeyword(event.target.value)}
          />
          <button type="submit" className="btn btn-secondary">
            {spec.submitLabel ?? "Search"}
          </button>
        </div>
      </div>

      <div className="list-controls-fields">
        {spec.facets.map((facet) => {
          const fieldId = `${id}-facet-${facet.name}`;
          const selected = value.filters[facet.name] ?? "";
          return (
            <div key={facet.name} className="list-controls-field">
              <label className="label" htmlFor={fieldId}>
                {facet.label}
              </label>
              <select
                id={fieldId}
                className="select"
                name={facet.name}
                value={selected}
                onChange={(event) => handleFacet(facet.name, event.target.value)}
              >
                <option value="">{facet.allLabel}</option>
                {facet.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          );
        })}

        <div className="list-controls-field">
          <label className="label" htmlFor={`${id}-sort`}>
            {spec.sortLabel ?? "Sort by"}
          </label>
          <select
            id={`${id}-sort`}
            className="select"
            name={sortParam}
            value={value.sort}
            onChange={(event) => handleSort(event.target.value as TSort)}
          >
            {spec.sortOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <p className="list-controls-count helper" role="status" aria-live="polite">
        {resultText ?? resultSentence(resultCount, totalCount, noun, plural)}
      </p>
    </form>
  );
}
