import { WebSocketServer, WebSocket } from 'ws';
import { Server } from 'http';
import { log } from './vite';

// Initialize WebSocket server connected to our HTTP server
export function setupWebSockets(server: Server) {
  const wss = new WebSocketServer({ 
    server,
    path: '/ws' // Use a specific path to avoid conflicts with Vite HMR
  });

  log('WebSocket server initialized', 'ws');

  wss.on('connection', (ws) => {
    log('Client connected to WebSocket server', 'ws');

    // Send initial connection success message
    ws.send(JSON.stringify({ 
      type: 'connection', 
      status: 'success', 
      message: 'Connected to ToDoo WebSocket server'
    }));

    ws.on('message', (message) => {
      try {
        // For debugging only
        log(`Received message: ${message}`, 'ws');
      } catch (error) {
        log(`Error processing WebSocket message: ${error}`, 'ws');
      }
    });

    ws.on('close', () => {
      log('Client disconnected from WebSocket server', 'ws');
    });
  });

  return wss;
}

// Function to broadcast task changes to all connected clients
export function broadcastTaskChange(wss: WebSocketServer, change: {
  type: 'create' | 'update' | 'delete';
  taskId: number;
  task?: any;
}) {
  if (!wss) return;

  const message = JSON.stringify({
    type: 'taskChange',
    change
  });

  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });

  log(`Broadcasted task change: ${change.type} for task ${change.taskId}`, 'ws');
}