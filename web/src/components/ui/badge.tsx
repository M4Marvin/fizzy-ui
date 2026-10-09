import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-md px-2 py-0.5 text-[0.7rem] font-bold uppercase tracking-wide transition-colors",
  {
    variants: {
      variant: {
        default: "bg-ctp-surface1 text-ctp-text",
        accent: "bg-ctp-blue text-ctp-crust",
        golden: "bg-ctp-yellow text-ctp-crust",
        done: "bg-ctp-green text-ctp-crust",
        muted: "text-ctp-subtext0",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
