import { Global, Module } from '@nestjs/common';
import { LlmService } from './llm.service';
import { ClaudeProvider } from './providers/claude.provider';
import { GroqProvider } from './providers/groq.provider';
import { OpenAiProvider } from './providers/openai.provider';

@Global()
@Module({
  providers: [ClaudeProvider, GroqProvider, OpenAiProvider, LlmService],
  exports: [LlmService],
})
export class LlmModule {}
