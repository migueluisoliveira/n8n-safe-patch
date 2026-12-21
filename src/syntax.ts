// n8n runs a Code node's text as the body of an async function. Compiling it the same way
// (without running it) catches a broken edit before it reaches the server.
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (body: string) => unknown;

// null when the code compiles, else the parser's message.
export function syntaxError(code: string): string | null {
  try {
    new AsyncFunction(code);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}
