"use client";

import { useState, type ComponentProps } from "react";
import { useFormStatus } from "react-dom";

/** Submit button that shows the busy spinner (globals.css) while its form action runs. */
export function SubmitButton({ disabled, ...props }: ComponentProps<"button">) {
  const { pending } = useFormStatus();
  return <button type="submit" {...props} disabled={disabled || pending} aria-busy={pending || undefined} />;
}

/** Button that shows the busy spinner until the promise returned by `onAction` settles. */
export function ActionButton({ onAction, disabled, ...props }: Omit<ComponentProps<"button">, "onClick"> & { onAction: () => unknown }) {
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      onClick={() => {
        setPending(true);
        void Promise.resolve(onAction()).finally(() => setPending(false));
      }}
    />
  );
}
