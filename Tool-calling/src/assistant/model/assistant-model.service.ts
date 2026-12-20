import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AIMessage, BaseMessage } from '@langchain/core/messages';
import { StructuredToolInterface } from '@langchain/core/tools';
import { ChatDeepSeek } from '@langchain/deepseek';
import { Environment } from '../../config/environment';

export interface AssistantModelSession {
  invoke(messages: BaseMessage[], allowTools: boolean): Promise<AIMessage>;
}

@Injectable()
export class AssistantModelService {
  constructor(private readonly config: ConfigService<Environment, true>) {}

  bindTools(tools: StructuredToolInterface[]): AssistantModelSession {
    const apiKey = this.config.get('DEEPSEEK_API_KEY', { infer: true });
    if (!apiKey)
      throw new ServiceUnavailableException(
        'DeepSeek API key is not configured',
      );
    const llm = new ChatDeepSeek({
      apiKey,
      model: this.config.get('DEEPSEEK_MODEL', { infer: true }),
      temperature: 0,
      maxTokens: 4096,
      timeout: 90000,
      maxRetries: 1,
      modelKwargs: { thinking: { type: 'disabled' } },
    });

    const withTools = llm.bindTools(tools);
    const finalOnly = llm.bindTools(tools, { tool_choice: 'none' });
    return {
      invoke: async (messages, allowTools) => {
        try {
          return await (allowTools ? withTools : finalOnly).invoke(messages);
        } catch {
          throw new ServiceUnavailableException(
            'DeepSeek is temporarily unavailable',
          );
        }
      },
    };
  }
}
