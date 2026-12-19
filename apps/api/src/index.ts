import { AGENT_NAME, PLATFORM_NAME } from '@circularos/shared';
import { env } from './config/env.js';
import { createApp } from './app.js';

const app = createApp();

app.listen(env.PORT, () => {
  console.log(`${PLATFORM_NAME} API (Agent: ${AGENT_NAME}) listening on http://localhost:${env.PORT}`);
});
