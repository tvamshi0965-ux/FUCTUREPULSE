import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io((import.meta.env.VITE_API_URL as string | undefined) || '/', {
      path: '/socket.io',
      auth: { token: localStorage.getItem('fp_token') ?? '' },
      transports: ['websocket', 'polling'],
    });
  }
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}
