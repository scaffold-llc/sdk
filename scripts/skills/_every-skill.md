
## Calling a command

A command is written here as its name, then its MCP action and tool the first time, like {{full:deploy.create}}. Over MCP, call that tool with that action. Call `command_describe` for the action before its first call, for its input. From code, the same command is a method of the `@scaffold-llc/sdk` package, like {{sdk:deploy.create}}.

## Rules

- Read before you change: look at what is there with the read commands first.
- Say each change in a line before you make it, and what undoes it.
- Ask the person before a change that cannot be undone. Those sit in the tools whose names end `_irreversible`.
- Never ask for a secret in the chat, and never put one in code or in an upload.
