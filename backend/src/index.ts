import { handleHttpRequest, scheduleSessionPurge } from "./app";

const port = Number(process.env.PORT ?? 4000);

scheduleSessionPurge();

Bun.serve({
  port,
  fetch: handleHttpRequest,
});

console.log(`Mentoring GraphQL backend on http://localhost:${port}/graphql`);