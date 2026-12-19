import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: '../../.env' });
dotenv.config();

const EnvSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1).default('postgresql://postgres:postgres@localhost:5432/circularos?schema=public'),
  JWT_SECRET: z.string().min(16).default('dev-circularos-chitti-secret-change-in-prod'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  GROQ_API_KEY: z.string().optional(),
  GROQ_TEXT_MODEL: z.string().default('openai/gpt-oss-120b'),
  GROQ_AUDIO_MODEL: z.string().default('whisper-large-v3-turbo'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  NVIDIA_API_KEY: z.string().optional(),
  NVIDIA_MODEL: z.string().default('nvidia/nemotron-3.5-lightning-30b-a3b'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  UPLOAD_DIR: z.string().default('uploads'),
});

export const env = EnvSchema.parse(process.env);
