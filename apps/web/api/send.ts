import { handleSend } from "../server/send";

export default {
  async fetch(request: Request): Promise<Response> {
    return handleSend(request, {
      CHANNELS_API_KEY: process.env.CHANNELS_API_KEY,
      CHANNELS_BASE_URL: process.env.CHANNELS_BASE_URL,
    });
  },
};
