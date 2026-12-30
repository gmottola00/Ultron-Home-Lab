/** The question behind a destructive call, in words. */
export function questionFor(tool: string, args: Record<string, unknown>): string {
  if (tool === "github__merge_pr") return `Merge pull request ${args.number}?`;
  const [system, action = system] = tool.split("__");
  const words = action.replaceAll("_", " ");
  return `${words[0].toUpperCase()}${words.slice(1)} on ${system}?`;
}
