import { handle } from "./worker.ts";

Deno.serve(request => handle(request, Deno.env.get, fetch));
