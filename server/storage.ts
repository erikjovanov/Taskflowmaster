import { 
  tasks, type Task, type InsertTask, 
  users, type User, type InsertUser,
  teams, type Team, type InsertTeam,
  teamMembers, type TeamMember, type InsertTeamMember,
  teamInvites, type TeamInvite, type InsertTeamInvite
} from "@shared/schema";
import { db } from "./db";
import { eq, and, sql, desc, asc, isNull, isNotNull, or, inArray } from "drizzle-orm";
import connectPg from "connect-pg-simple";
import session from "express-session";
import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import pg from "pg";
import crypto from 'crypto';

// Import team storage functions
import * as TeamStorage from './team-storage';

export interface IStorage {
  // User methods
  getUser(id: number): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  
  // Task methods
  getTasks(userId: number): Promise<Task[]>;
  getTaskById(id: number): Promise<Task | undefined>;
  createTask(task: InsertTask): Promise<Task>;
  updateTask(id: number, task: Partial<InsertTask>): Promise<Task | undefined>;
  deleteTask(id: number): Promise<boolean>;
  getTasksByDate(userId: number, date: Date): Promise<Task[]>;
  
  // Team methods
  getTeams(userId: number): Promise<Team[]>;
  getTeamById(id: number): Promise<Team | undefined>;
  createTeam(team: InsertTeam): Promise<Team>;
  updateTeam(id: number, team: Partial<InsertTeam>): Promise<Team | undefined>;
  deleteTeam(id: number): Promise<boolean>;
  
  // Team membership methods
  getTeamMembers(teamId: number): Promise<(TeamMember & { user: User })[]>;
  getTeamMember(teamId: number, userId: number): Promise<TeamMember | undefined>;
  addTeamMember(member: InsertTeamMember): Promise<TeamMember>;
  updateTeamMember(teamId: number, userId: number, role: string): Promise<TeamMember | undefined>;
  removeTeamMember(teamId: number, userId: number): Promise<boolean>;
  
  // Team invites methods
  createTeamInvite(invite: Omit<InsertTeamInvite, "token" | "expiresAt">): Promise<TeamInvite>;
  getTeamInviteByToken(token: string): Promise<(TeamInvite & { team: Team }) | undefined>;
  getPendingTeamInvites(teamId: number): Promise<TeamInvite[]>;
  updateTeamInviteStatus(id: number, status: "pending" | "accepted" | "rejected"): Promise<TeamInvite | undefined>;
  deleteTeamInvite(id: number): Promise<boolean>;
  
  // Team task methods
  getTeamTasks(teamId: number): Promise<Task[]>;
  
  // Session store for authentication
  sessionStore: session.Store;
}

export class DatabaseStorage implements IStorage {
  sessionStore: session.Store;
  private scryptAsync = promisify(scrypt);
  
  // Password hashing function
  private async hashDemoPassword(password: string) {
    const salt = randomBytes(16).toString("hex");
    const buf = (await this.scryptAsync(password, salt, 64)) as Buffer;
    return `${buf.toString("hex")}.${salt}`;
  }
  
  constructor() {
    // Set up session store with Postgres
    const PostgresSessionStore = connectPg(session);
    
    // Create a new pg Pool using environment variables
    const pgPool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
    });
    
    this.sessionStore = new PostgresSessionStore({
      pool: pgPool,
      createTableIfMissing: true,
    });
    
    // Initialize the database with a demo user if needed
    this.initDatabase();
  }
  
  private async initDatabase() {
    try {
      // Check if we have a demo user
      const demoUser = await this.getUserByUsername("demo");
      
      // If no demo user, create one
      if (!demoUser) {
        // Import the hashPassword function from auth.ts - we'll use a simple hash here since we can't import
        const hashedPassword = await this.hashDemoPassword("password123");
        
        await this.createUser({
          username: "demo",
          password: hashedPassword,
          email: "demo@example.com",
          fullName: "Demo User"
        });
        
        // If this is the first run, add some sample tasks for the demo user
        const demoUserCreated = await this.getUserByUsername("demo");
        if (demoUserCreated) {
          const userId = demoUserCreated.id;
          
          // Sample tasks
          await this.createTask({
            title: "Complete project proposal",
            userId,
            priority: "high",
            completed: false,
            dueDate: new Date(new Date().setHours(17, 0, 0, 0)),
            notes: "Include all the requirements and timeline",
          });
          
          await this.createTask({
            title: "Review team progress",
            userId,
            priority: "medium",
            completed: false,
            dueDate: new Date(new Date().setDate(new Date().getDate() + 1)),
            notes: "Check status reports from all team members",
          });
          
          await this.createTask({
            title: "Update documentation",
            userId,
            priority: "low",
            completed: false,
            dueDate: new Date(new Date().setDate(new Date().getDate() + 3)),
            notes: "Update API documentation and usage examples",
          });
          
          await this.createTask({
            title: "Weekly team meeting",
            userId,
            priority: "medium",
            completed: true,
            dueDate: new Date(new Date().setDate(new Date().getDate() - 2)),
            notes: "Discuss project roadmap and blockers",
          });
        }
      }
    } catch (error) {
      console.error("Error initializing database:", error);
    }
  }

  async getUser(id: number): Promise<User | undefined> {
    try {
      const [user] = await db.select().from(users).where(eq(users.id, id));
      return user;
    } catch (error) {
      console.error("Error getting user by ID:", error);
      return undefined;
    }
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    try {
      const [user] = await db.select().from(users).where(eq(users.username, username));
      return user;
    } catch (error) {
      console.error("Error getting user by username:", error);
      return undefined;
    }
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async getTasks(userId: number): Promise<Task[]> {
    try {
      return await db.select().from(tasks).where(eq(tasks.userId, userId));
    } catch (error) {
      console.error("Error getting tasks:", error);
      return [];
    }
  }

  async getTaskById(id: number): Promise<Task | undefined> {
    try {
      const [task] = await db.select().from(tasks).where(eq(tasks.id, id));
      return task;
    } catch (error) {
      console.error("Error getting task by ID:", error);
      return undefined;
    }
  }

  async createTask(insertTask: InsertTask): Promise<Task> {
    const [task] = await db.insert(tasks).values(insertTask).returning();
    return task;
  }

  async updateTask(id: number, taskUpdate: Partial<InsertTask>): Promise<Task | undefined> {
    try {
      const [updatedTask] = await db
        .update(tasks)
        .set(taskUpdate)
        .where(eq(tasks.id, id))
        .returning();
      return updatedTask;
    } catch (error) {
      console.error("Error updating task:", error);
      return undefined;
    }
  }

  async deleteTask(id: number): Promise<boolean> {
    try {
      const result = await db.delete(tasks).where(eq(tasks.id, id)).returning();
      return result.length > 0;
    } catch (error) {
      console.error("Error deleting task:", error);
      return false;
    }
  }

  async getTasksByDate(userId: number, date: Date): Promise<Task[]> {
    try {
      // Ensure we're working with a proper date object
      const parsedDate = new Date(date);
      // Format date as ISO string for SQL compatibility
      const startOfDay = new Date(parsedDate);
      startOfDay.setHours(0, 0, 0, 0);
      
      const endOfDay = new Date(parsedDate);
      endOfDay.setHours(23, 59, 59, 999);
      
      // Use formatted date strings in the query to avoid PostgreSQL type issues
      const startDateStr = startOfDay.toISOString();
      const endDateStr = endOfDay.toISOString();
      
      return await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, userId),
            sql`${tasks.dueDate} >= ${startDateStr} AND ${tasks.dueDate} <= ${endDateStr}`
          )
        );
    } catch (error) {
      console.error("Error getting tasks by date:", error);
      return [];
    }
  }

  // User methods
  async getUserByEmail(email: string): Promise<User | undefined> {
    return TeamStorage.getUserByEmail(email);
  }

  // Team methods
  async getTeams(userId: number): Promise<Team[]> {
    return TeamStorage.getTeams(userId);
  }

  async getTeamById(id: number): Promise<Team | undefined> {
    return TeamStorage.getTeamById(id);
  }

  async createTeam(team: InsertTeam): Promise<Team> {
    return TeamStorage.createTeam(team);
  }

  async updateTeam(id: number, team: Partial<InsertTeam>): Promise<Team | undefined> {
    return TeamStorage.updateTeam(id, team);
  }

  async deleteTeam(id: number): Promise<boolean> {
    return TeamStorage.deleteTeam(id);
  }

  // Team membership methods
  async getTeamMembers(teamId: number): Promise<(TeamMember & { user: User })[]> {
    return TeamStorage.getTeamMembers(teamId);
  }

  async getTeamMember(teamId: number, userId: number): Promise<TeamMember | undefined> {
    return TeamStorage.getTeamMember(teamId, userId);
  }

  async addTeamMember(member: InsertTeamMember): Promise<TeamMember> {
    return TeamStorage.addTeamMember(member);
  }

  async updateTeamMember(teamId: number, userId: number, role: string): Promise<TeamMember | undefined> {
    return TeamStorage.updateTeamMember(teamId, userId, role);
  }

  async removeTeamMember(teamId: number, userId: number): Promise<boolean> {
    return TeamStorage.removeTeamMember(teamId, userId);
  }

  // Team invites methods
  async createTeamInvite(invite: Omit<InsertTeamInvite, "token" | "expiresAt">): Promise<TeamInvite> {
    return TeamStorage.createTeamInvite(invite);
  }

  async getTeamInviteByToken(token: string): Promise<(TeamInvite & { team: Team }) | undefined> {
    return TeamStorage.getTeamInviteByToken(token);
  }

  async getPendingTeamInvites(teamId: number): Promise<TeamInvite[]> {
    return TeamStorage.getPendingTeamInvites(teamId);
  }

  async updateTeamInviteStatus(id: number, status: "pending" | "accepted" | "rejected"): Promise<TeamInvite | undefined> {
    return TeamStorage.updateTeamInviteStatus(id, status);
  }

  async deleteTeamInvite(id: number): Promise<boolean> {
    return TeamStorage.deleteTeamInvite(id);
  }

  // Team task methods
  async getTeamTasks(teamId: number): Promise<Task[]> {
    return TeamStorage.getTeamTasks(teamId);
  }
}

// Use DatabaseStorage instead of MemStorage
export const storage = new DatabaseStorage();
