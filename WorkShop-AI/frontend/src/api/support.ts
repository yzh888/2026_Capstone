import { apiRequest } from './client';
import type { Conversation, Message } from '../types/api';

export const supportApi = {
  createConversation(providerId: string) {
    return apiRequest<{ conversation: Conversation }>('/conversations', {
      method: 'POST',
      body: JSON.stringify({ providerId }),
    });
  },

  sendMessage(conversationId: string, body: string) {
    return apiRequest<{ message: Message }>(`/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  },
};
