import { 
  teams, type Team, type InsertTeam,
  teamMembers, type TeamMember, type InsertTeamMember,
  teamInvites, type TeamInvite, type InsertTeamInvite,
  users, type User, tasks, type Task
} from "@shared/schema";
import { db } from "./db";
import { eq, and, sql, desc, asc, isNull, isNotNull, or, inArray } from "drizzle-orm";
import crypto from 'crypto';

// Team methods
export async function getTeams(userId: number): Promise<Team[]> {
  try {
    // Get teams where user is a member
    const memberTeams = await db
      .select({
        team: teams
      })
      .from(teamMembers)
      .innerJoin(teams, eq(teamMembers.teamId, teams.id))
      .where(eq(teamMembers.userId, userId));
    
    return memberTeams.map(result => result.team);
  } catch (error) {
    console.error("Error getting teams:", error);
    return [];
  }
}

export async function getTeamById(id: number): Promise<Team | undefined> {
  try {
    const [team] = await db.select().from(teams).where(eq(teams.id, id));
    return team;
  } catch (error) {
    console.error("Error getting team by ID:", error);
    return undefined;
  }
}

export async function createTeam(team: InsertTeam): Promise<Team> {
  const [newTeam] = await db.insert(teams).values(team).returning();
  
  // Automatically add the creator as a team member with owner role
  await db.insert(teamMembers).values({
    teamId: newTeam.id,
    userId: team.createdBy,
    role: "owner"
  });
  
  return newTeam;
}

export async function updateTeam(id: number, teamUpdate: Partial<InsertTeam>): Promise<Team | undefined> {
  try {
    const [updatedTeam] = await db
      .update(teams)
      .set({
        ...teamUpdate,
        updatedAt: new Date()
      })
      .where(eq(teams.id, id))
      .returning();
    return updatedTeam;
  } catch (error) {
    console.error("Error updating team:", error);
    return undefined;
  }
}

export async function deleteTeam(id: number): Promise<boolean> {
  try {
    // Delete the team (cascade will handle members and invites)
    const result = await db.delete(teams).where(eq(teams.id, id)).returning();
    return result.length > 0;
  } catch (error) {
    console.error("Error deleting team:", error);
    return false;
  }
}

// Team membership methods
export async function getTeamMembers(teamId: number): Promise<(TeamMember & { user: User })[]> {
  try {
    const results = await db
      .select({
        id: teamMembers.id,
        teamId: teamMembers.teamId,
        userId: teamMembers.userId,
        role: teamMembers.role,
        joinedAt: teamMembers.joinedAt,
        user: users
      })
      .from(teamMembers)
      .innerJoin(users, eq(teamMembers.userId, users.id))
      .where(eq(teamMembers.teamId, teamId));
    
    return results.map(result => ({
      id: result.id,
      teamId: result.teamId,
      userId: result.userId,
      role: result.role,
      joinedAt: result.joinedAt,
      user: result.user
    }));
  } catch (error) {
    console.error("Error getting team members:", error);
    return [];
  }
}

export async function getTeamMember(teamId: number, userId: number): Promise<TeamMember | undefined> {
  try {
    const [member] = await db
      .select()
      .from(teamMembers)
      .where(and(
        eq(teamMembers.teamId, teamId),
        eq(teamMembers.userId, userId)
      ));
    return member;
  } catch (error) {
    console.error("Error getting team member:", error);
    return undefined;
  }
}

export async function addTeamMember(member: InsertTeamMember): Promise<TeamMember> {
  const [newMember] = await db
    .insert(teamMembers)
    .values(member)
    .returning();
  return newMember;
}

export async function updateTeamMember(teamId: number, userId: number, role: string): Promise<TeamMember | undefined> {
  try {
    const [updatedMember] = await db
      .update(teamMembers)
      .set({ role })
      .where(and(
        eq(teamMembers.teamId, teamId),
        eq(teamMembers.userId, userId)
      ))
      .returning();
    return updatedMember;
  } catch (error) {
    console.error("Error updating team member:", error);
    return undefined;
  }
}

export async function removeTeamMember(teamId: number, userId: number): Promise<boolean> {
  try {
    const result = await db
      .delete(teamMembers)
      .where(and(
        eq(teamMembers.teamId, teamId),
        eq(teamMembers.userId, userId)
      ))
      .returning();
    return result.length > 0;
  } catch (error) {
    console.error("Error removing team member:", error);
    return false;
  }
}

// Team invites methods
export async function createTeamInvite(invite: Omit<InsertTeamInvite, "token" | "expiresAt">): Promise<TeamInvite> {
  // Generate a random token
  const token = crypto.randomBytes(32).toString('hex');
  
  // Set expiration date (7 days from now)
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 7);
  
  const [newInvite] = await db
    .insert(teamInvites)
    .values({
      ...invite,
      token,
      expiresAt,
      status: "pending" as const
    })
    .returning();
  
  return newInvite;
}

export async function getTeamInviteByToken(token: string): Promise<(TeamInvite & { team: Team }) | undefined> {
  try {
    const results = await db
      .select({
        invite: teamInvites,
        team: teams
      })
      .from(teamInvites)
      .innerJoin(teams, eq(teamInvites.teamId, teams.id))
      .where(eq(teamInvites.token, token));
    
    if (results.length === 0) {
      return undefined;
    }
    
    const result = results[0];
    return {
      ...result.invite,
      team: result.team
    };
  } catch (error) {
    console.error("Error getting invite by token:", error);
    return undefined;
  }
}

export async function getPendingTeamInvites(teamId: number): Promise<TeamInvite[]> {
  try {
    return await db
      .select()
      .from(teamInvites)
      .where(and(
        eq(teamInvites.teamId, teamId),
        eq(teamInvites.status, "pending")
      ));
  } catch (error) {
    console.error("Error getting pending invites:", error);
    return [];
  }
}

export async function updateTeamInviteStatus(id: number, status: "pending" | "accepted" | "rejected"): Promise<TeamInvite | undefined> {
  try {
    const [updatedInvite] = await db
      .update(teamInvites)
      .set({ status })
      .where(eq(teamInvites.id, id))
      .returning();
    return updatedInvite;
  } catch (error) {
    console.error("Error updating invite status:", error);
    return undefined;
  }
}

export async function deleteTeamInvite(id: number): Promise<boolean> {
  try {
    const result = await db
      .delete(teamInvites)
      .where(eq(teamInvites.id, id))
      .returning();
    return result.length > 0;
  } catch (error) {
    console.error("Error deleting invite:", error);
    return false;
  }
}

// Team task methods
export async function getTeamTasks(teamId: number): Promise<Task[]> {
  try {
    return await db
      .select()
      .from(tasks)
      .where(eq(tasks.teamId, teamId));
  } catch (error) {
    console.error("Error getting team tasks:", error);
    return [];
  }
}

export async function getUserByEmail(email: string): Promise<User | undefined> {
  try {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email));
    return user;
  } catch (error) {
    console.error("Error getting user by email:", error);
    return undefined;
  }
}