"use client";

import { Button } from "@/components/ui";

export const PrintButton = () => <Button variant="secondary" onClick={() => window.print()}>Print</Button>;
