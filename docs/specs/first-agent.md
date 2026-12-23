# First agent — standalone quickstart

## Behaviour

Build a terminal calculator demo with the Deep Agents JavaScript SDK and the
LangChain skill that replaces the retired TypeScript quickstart. This is a
standalone example, separate from Repograph's phase work.

Use the user's OpenRouter key and a named model that supports tool calling.
The agent answers an arithmetic question by calling a calculator tool for each
step. Addition, subtraction, multiplication and division accept finite numbers;
division by zero returns a clear failure. Do not evaluate user input as code.

Read credentials from the existing local environment file, without printing them.
Send traces to `https://eu.api.smith.langchain.com`, in project `my-first-agent`.
Check the response cache inside the traced request, keyed by the question, model
and demo version. A repeated question produces a trace without a model call.
Flush tracing before the terminal command exits. Missing credentials, provider
failures and tracing configuration failures must produce clear errors.
Trace verification allows a short, bounded retry for a newly submitted trace
returning 404. Other failures still fail immediately. Print the completed answer
before trace verification so a tracing failure does not hide a valid calculation.

Install only the approved dependencies: `deepagents`, `langchain`,
`@langchain/core`, `@langchain/openrouter`, `langsmith` and `zod`.
Keep the app's existing behaviour and uncommitted work intact.

## Acceptance check

1. Run the documented terminal command. It uses the calculator and answers
   `(17 * 23) + 19` with `410`.
2. Run the same question again. It reports a cache hit and returns `410`.
3. In the EU LangSmith dashboard, open `my-first-agent`. Both requests appear;
   the first contains model and calculator activity, the second no model call.
4. Ask another arithmetic question using the documented command argument.
   The agent uses the calculator and prints its answer.

Terminal verification: TypeScript, lint and the production build. The LangSmith
dashboard check is manual.
