import { T } from "gt-react";
import type { ReactNode } from "react";

/** The new-chat headline while the first message decides the project; `children` is the picker. */
export function AutoProjectHeadline({ children }: { readonly children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center">
      <h1 className="w-full text-center font-normal text-2xl text-foreground tracking-tight sm:text-3xl">
        <T>What should we work on?</T>
      </h1>
      <p className="mt-2 flex h-6 w-full items-center justify-center text-sm">{children}</p>
    </div>
  );
}
