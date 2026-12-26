import * as React from "react";
import { cn } from "@/lib/utils";
import { FieldContext } from "@/components/ui/field";

const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => {
    const errorId = React.useContext(FieldContext);
    const describedBy = [props["aria-describedby"], errorId].filter(Boolean).join(" ");
    return (
      <input
        type={type}
        ref={ref}
        className={cn(
          "flex min-h-10 w-full rounded-md border border-input bg-ctp-mantle px-3 py-1 text-base text-ctp-text shadow-xs outline-none transition-[border-color,box-shadow] duration-150 ease-out placeholder:text-ctp-subtext0 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
          className
        )}
        {...props}
        aria-describedby={describedBy || undefined}
      />
    );
  }
);
Input.displayName = "Input";

const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => {
    const errorId = React.useContext(FieldContext);
    const describedBy = [props["aria-describedby"], errorId].filter(Boolean).join(" ");
    return (
      <textarea
        ref={ref}
        className={cn(
          "flex min-h-[6rem] w-full rounded-md border border-input bg-ctp-mantle px-3 py-2 text-base text-ctp-text shadow-xs outline-none transition-[border-color,box-shadow] duration-150 ease-out placeholder:text-ctp-subtext0 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
          className
        )}
        {...props}
        aria-describedby={describedBy || undefined}
      />
    );
  }
);
Textarea.displayName = "Textarea";

export { Input, Textarea };
