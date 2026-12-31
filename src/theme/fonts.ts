import { Inter, Lora, Playfair_Display } from "next/font/google";
import type { HeadingFont } from "./tokens";

const playfair = Playfair_Display({ variable: "--font-heading", subsets: ["latin"] });
const lora = Lora({ variable: "--font-heading", subsets: ["latin"] });
const inter = Inter({ variable: "--font-heading", subsets: ["latin"] });
export const bodyFont = Inter({ variable: "--font-body", subsets: ["latin"] });

export const headingFonts: Record<HeadingFont, { variable: string }> = { playfair, inter, lora };
