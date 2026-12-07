import { cva } from "class-variance-authority";

/** Kept out of the client module, so server components can style a link as a button. */
export const buttonStyles = cva(
  "inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-proof text-white hover:bg-proof/90",
        secondary: "border bg-surface hover:bg-paper",
        ghost: "hover:bg-ink/5",
        danger: "bg-flag text-white hover:bg-flag/90",
      },
      size: { sm: "h-8 px-3 text-sm", md: "h-10 px-4 text-sm", lg: "h-12 px-5 text-base", icon: "size-10" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);
