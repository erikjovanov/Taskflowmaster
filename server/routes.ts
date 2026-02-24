import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { insertTaskSchema, taskSchema } from "@shared/schema";
import { setupAuth } from "./auth";
import { registerTeamRoutes } from "./team-routes";
import { setupWebSockets, broadcastTaskChange } from "./websocket";
import { WebSocketServer } from "ws";

export async function registerRoutes(app: Express): Promise<Server> {
  // Set up authentication
  setupAuth(app);
  
  // Register team routes
  registerTeamRoutes(app);
  
  // API routes
  app.get("/api/tasks", async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ message: "Authentication required" });
    }
    
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(400).json({ message: "User ID not found" });
      }
      
      const tasks = await storage.getTasks(userId);
      return res.json(tasks);
    } catch (error) {
      console.error("Error fetching tasks:", error);
      return res.status(500).json({ message: "Failed to fetch tasks" });
    }
  });

  app.get("/api/tasks/:id", async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ message: "Authentication required" });
    }
    
    const taskId = parseInt(req.params.id);
    
    if (isNaN(taskId)) {
      return res.status(400).json({ message: "Invalid task ID" });
    }
    
    try {
      const task = await storage.getTaskById(taskId);
      
      if (!task) {
        return res.status(404).json({ message: "Task not found" });
      }
      
      return res.json(task);
    } catch (error) {
      console.error("Error fetching task:", error);
      return res.status(500).json({ message: "Failed to fetch task" });
    }
  });

  app.post("/api/tasks", async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ message: "Authentication required" });
    }
    
    try {
      req.body.userId = req.user.id;
      
      // Convert dueDate to Date object if it's a string
      if (req.body.dueDate && typeof req.body.dueDate === 'string') {
        const dateObj = new Date(req.body.dueDate);
        if (isNaN(dateObj.getTime())) {
          return res.status(400).json({ message: "Invalid date format in request" });
        }
        req.body.dueDate = dateObj;
      }
      
      const validatedData = taskSchema.parse(req.body);
      const newTask = await storage.createTask(validatedData);
      
      // Broadcast the new task to all clients
      if ((httpServer as any).wss) {
        broadcastTaskChange((httpServer as any).wss, {
          type: 'create',
          taskId: newTask.id,
          task: newTask
        });
      }
      
      return res.status(201).json(newTask);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: `Validation error: ${error.message}` });
      }
      console.error("Error creating task:", error);
      return res.status(500).json({ message: "Failed to create task" });
    }
  });

  app.patch("/api/tasks/:id", async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ message: "Authentication required" });
    }
    
    const taskId = parseInt(req.params.id);
    
    if (isNaN(taskId)) {
      return res.status(400).json({ message: "Invalid task ID" });
    }
    
    try {
      const existingTask = await storage.getTaskById(taskId);
      
      if (!existingTask) {
        return res.status(404).json({ message: "Task not found" });
      }
      
      // Validate the update data with proper date handling
      const partialTaskSchema = taskSchema.partial();
      
      // Convert dueDate to Date object if it's a string
      if (req.body.dueDate && typeof req.body.dueDate === 'string') {
        const dateObj = new Date(req.body.dueDate);
        if (isNaN(dateObj.getTime())) {
          return res.status(400).json({ message: "Invalid date format in request" });
        }
        req.body.dueDate = dateObj;
      }
      
      const validatedData = partialTaskSchema.parse(req.body);
      
      const updatedTask = await storage.updateTask(taskId, validatedData);
      
      // Broadcast the updated task to all clients
      if ((httpServer as any).wss) {
        broadcastTaskChange((httpServer as any).wss, {
          type: 'update',
          taskId,
          task: updatedTask
        });
      }
      
      return res.json(updatedTask);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: `Validation error: ${error.message}` });
      }
      console.error("Error updating task:", error);
      return res.status(500).json({ message: "Failed to update task" });
    }
  });

  app.delete("/api/tasks/:id", async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ message: "Authentication required" });
    }
    
    const taskId = parseInt(req.params.id);
    
    if (isNaN(taskId)) {
      return res.status(400).json({ message: "Invalid task ID" });
    }
    
    try {
      const deleted = await storage.deleteTask(taskId);
      
      if (!deleted) {
        return res.status(404).json({ message: "Task not found" });
      }
      
      // Broadcast the task deletion to all clients
      if ((httpServer as any).wss) {
        broadcastTaskChange((httpServer as any).wss, {
          type: 'delete',
          taskId,
          task: null
        });
      }
      
      return res.status(204).end();
    } catch (error) {
      console.error("Error deleting task:", error);
      return res.status(500).json({ message: "Failed to delete task" });
    }
  });

  app.get("/api/tasks/date/:date", async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ message: "Authentication required" });
    }
    
    const userId = req.user.id;
    const dateParam = req.params.date;
    
    try {
      const date = new Date(dateParam);
      
      if (isNaN(date.getTime())) {
        return res.status(400).json({ message: "Invalid date format" });
      }
      
      const tasks = await storage.getTasksByDate(userId, date);
      return res.json(tasks);
    } catch (error) {
      console.error("Error fetching tasks by date:", error);
      return res.status(500).json({ message: "Failed to fetch tasks" });
    }
  });

  // Create HTTP server
  const httpServer = createServer(app);
  
  // Set up WebSocket server
  const wss = setupWebSockets(httpServer);
  
  // Store WebSocket server instance on the HTTP server object for reference
  (httpServer as any).wss = wss;
  
  return httpServer;
}
