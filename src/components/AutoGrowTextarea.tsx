"use client";

import { forwardRef, useEffect, useRef } from "react";

interface Props extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> {
  value: string;
  onValueChange: (value: string) => void;
}

/**
 * A textarea that grows to its content instead of clipping a sentence at a
 * fixed row height. Used where an admin edits prose that must be readable
 * in full at every viewport (the judge instruction on a rubric field).
 */
export const AutoGrowTextarea = forwardRef<HTMLTextAreaElement, Props>(function AutoGrowTextarea(
  { value, onValueChange, className, ...rest },
  forwardedRef,
) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const resize = () => {
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  };

  useEffect(() => {
    resize();
  }, [value]);

  return (
    <textarea
      ref={(node) => {
        ref.current = node;
        if (typeof forwardedRef === "function") forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      }}
      rows={1}
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
      onInput={resize}
      className={className}
      {...rest}
    />
  );
});
