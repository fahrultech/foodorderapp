import { INestApplication, ValidationPipe } from '@nestjs/common';
import { BodyCodepointsPipe } from './body-codepoints';

/**
 * The exact ValidationPipe options the app boots with (src/main.ts).
 * Exported so specs exercise the *real* production configuration instead
 * of re-declaring it and drifting away.
 */
export const GLOBAL_VALIDATION_PIPE_OPTIONS = {
  whitelist: true,
  transform: true,
  forbidUnknownValues: true,
} as const;

export function createGlobalValidationPipe(): ValidationPipe {
  return new ValidationPipe(GLOBAL_VALIDATION_PIPE_OPTIONS);
}

/**
 * THE global pipe stack, registered in production order: the write-side
 * codepoint strip (session 162) runs BEFORE ValidationPipe, so every DTO
 * validator — and every driver-bound string behind it — sees only legal
 * UTF-8. Single registration helper so main.ts and every HTTP harness
 * wire the identical stack (spec==prod by construction).
 */
export function registerGlobalPipes(app: INestApplication): void {
  app.useGlobalPipes(new BodyCodepointsPipe(), createGlobalValidationPipe());
}
