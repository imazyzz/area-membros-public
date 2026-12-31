import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/server/auth";

// Built per request so the build never reads env or opens the DB.
export const GET = (request: Request) => toNextJsHandler(getAuth()).GET(request);
export const POST = (request: Request) => toNextJsHandler(getAuth()).POST(request);
