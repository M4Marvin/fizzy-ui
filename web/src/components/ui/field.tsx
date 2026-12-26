import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// Ties a FieldError to the input rendered inside the same Field.
// oxlint-disable-next-line react/only-export-components -- consumed by input.tsx
export const FieldContext = React.createContext<string | null>(null);

function FieldGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-group"
      className={cn("group/field-group @container/field-group flex w-full flex-col gap-4", className)}
      {...props}
    />
  );
}

function FieldSet({ className, ...props }: React.ComponentProps<"fieldset">) {
  return (
    <fieldset
      data-slot="field-set"
      className={cn("flex flex-col gap-4", className)}
      {...props}
    />
  );
}

function FieldLegend({ className, variant = "legend", ...props }: React.ComponentProps<"legend"> & { variant?: "legend" | "label" }) {
  return (
    <legend
      data-slot="field-legend"
      data-variant={variant}
      className={cn(
        "mb-1 font-medium data-[variant=label]:text-sm data-[variant=legend]:text-base",
        className
      )}
      {...props}
    />
  );
}

const fieldVariants = cva("group/field flex w-full gap-2 data-[invalid=true]:text-ctp-red", {
  variants: {
    orientation: {
      vertical: "flex-col [&>*]:w-full [&>.sr-only]:sr-only",
      horizontal: "flex-row items-center [&>[data-slot=field-label]]:flex-auto",
      responsive: "flex-col @md/field-group:flex-row @md/field-group:items-center [&>*]:w-full [&>.sr-only]:sr-only",
    },
  },
  defaultVariants: { orientation: "vertical" },
});

function Field({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof fieldVariants>) {
  const errorId = React.useId();
  return (
    <FieldContext.Provider value={errorId}>
      <div
        role="group"
        data-slot="field"
        data-orientation={orientation}
        className={cn(fieldVariants({ orientation }), className)}
        {...props}
      />
    </FieldContext.Provider>
  );
}

function FieldContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="field-content" className={cn("flex flex-1 flex-col gap-1.5 leading-snug", className)} {...props} />;
}

function FieldLabel({ className, ...props }: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="field-label"
      className={cn(
        "flex w-fit items-center gap-2 text-sm font-bold leading-none group-data-[disabled=true]/field:opacity-50",
        className
      )}
      {...props}
    />
  );
}

function FieldDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-description"
      className={cn(
        "text-sm font-normal leading-normal text-ctp-subtext0 group-has-[[data-orientation=horizontal]]/field:text-balance",
        "group-has-[[data-orientation=horizontal]]/field:mb-0 last:mt-0 nth-last-2:-mt-1",
        className
      )}
      {...props}
    />
  );
}

function FieldError({ className, errors, children, ...props }: React.ComponentProps<"div"> & { errors?: readonly unknown[] }) {
  const contextId = React.useContext(FieldContext);
  const generatedId = React.useId();
  const content =
    children ??
    errors?.map((e, i) =>
      e && typeof e === "object" && "message" in e ? <div key={i}>{String((e as { message: unknown }).message)}</div> : null
    );
  if (!content) return null;
  return (
    <div
      id={contextId ?? generatedId}
      role="alert"
      data-slot="field-error"
      className={cn("text-sm font-normal text-ctp-red", className)}
      {...props}
    >
      {content}
    </div>
  );
}

export { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet };
