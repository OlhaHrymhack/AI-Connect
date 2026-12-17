import { testAiEnv } from './env'

// Overrides anything inherited from the shell.
Object.assign(process.env, testAiEnv())
