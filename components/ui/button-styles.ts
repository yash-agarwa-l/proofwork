import { cva } from "class-variance-authority";

/** Kept out of the client module, so server components can style a link as a button. */
export const buttonStyles = cva(
  "inline-flex items-center justify-center gap-2 rounded-full border font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "border-ink bg-ink text-paper hover:bg-ink/85",
        secondary: "border-ink/25 bg-card text-ink hover:border-ink",
        ghost: "border-transparent hover:bg-ink/5",
        danger: "border-danger bg-danger text-white hover:bg-danger/90",
      },
      size: { sm: "h-8 px-4 text-sm", md: "h-10 px-5 text-sm", lg: "h-12 px-7 text-base", icon: "size-10" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);
