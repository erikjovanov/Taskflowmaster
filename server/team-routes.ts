import { Express, Request, Response } from "express";
import { storage } from "./storage";
import crypto from "crypto";
import { InsertTeam, InsertTeamInvite, InsertTeamMember } from "@shared/schema";
import { randomUUID } from "crypto";

export function registerTeamRoutes(app: Express) {
  // Middleware to check if user is authenticated
  const requireAuth = (req: Request, res: Response, next: Function) => {
    if (!req.isAuthenticated()) {
      return res.status(401).send("Authentication required");
    }
    next();
  };

  // Get all teams for the authenticated user
  app.get("/api/teams", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ error: "User not authenticated" });
      }

      const teams = await storage.getTeams(userId);
      res.json(teams);
    } catch (error) {
      console.error("Error fetching teams:", error);
      res.status(500).json({ error: "Failed to fetch teams" });
    }
  });

  // Get a specific team by ID
  app.get("/api/teams/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const teamId = parseInt(req.params.id);
      const team = await storage.getTeamById(teamId);

      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      // Check if user is a member of the team
      const userId = req.user?.id;
      const membership = await storage.getTeamMember(teamId, userId!);
      
      if (!membership) {
        return res.status(403).json({ error: "You don't have access to this team" });
      }

      res.json(team);
    } catch (error) {
      console.error("Error fetching team:", error);
      res.status(500).json({ error: "Failed to fetch team" });
    }
  });

  // Create a new team
  app.post("/api/teams", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ error: "User not authenticated" });
      }

      const teamData: InsertTeam = {
        name: req.body.name,
        description: req.body.description || null,
        createdBy: userId
      };

      const newTeam = await storage.createTeam(teamData);
      res.status(201).json(newTeam);
    } catch (error) {
      console.error("Error creating team:", error);
      res.status(500).json({ error: "Failed to create team" });
    }
  });

  // Update a team
  app.patch("/api/teams/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const teamId = parseInt(req.params.id);
      const userId = req.user?.id;

      // Check if team exists
      const team = await storage.getTeamById(teamId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      // Check if user is the owner or admin of the team
      const membership = await storage.getTeamMember(teamId, userId!);
      if (!membership || (membership.role !== "owner" && membership.role !== "admin")) {
        return res.status(403).json({ error: "You don't have permission to update this team" });
      }

      const updateData: Partial<InsertTeam> = {
        name: req.body.name,
        description: req.body.description
      };

      const updatedTeam = await storage.updateTeam(teamId, updateData);
      res.json(updatedTeam);
    } catch (error) {
      console.error("Error updating team:", error);
      res.status(500).json({ error: "Failed to update team" });
    }
  });

  // Delete a team
  app.delete("/api/teams/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const teamId = parseInt(req.params.id);
      const userId = req.user?.id;

      // Check if team exists
      const team = await storage.getTeamById(teamId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      // Check if user is the owner of the team
      if (team.createdBy !== userId) {
        return res.status(403).json({ error: "Only the team owner can delete a team" });
      }

      const result = await storage.deleteTeam(teamId);
      
      if (result) {
        res.status(200).json({ message: "Team deleted successfully" });
      } else {
        res.status(500).json({ error: "Failed to delete team" });
      }
    } catch (error) {
      console.error("Error deleting team:", error);
      res.status(500).json({ error: "Failed to delete team" });
    }
  });

  // Get all members of a team
  app.get("/api/teams/:id/members", requireAuth, async (req: Request, res: Response) => {
    try {
      const teamId = parseInt(req.params.id);
      const userId = req.user?.id;

      // Check if team exists
      const team = await storage.getTeamById(teamId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      // Check if user is a member of the team
      const membership = await storage.getTeamMember(teamId, userId!);
      if (!membership) {
        return res.status(403).json({ error: "You don't have access to this team" });
      }

      const members = await storage.getTeamMembers(teamId);
      res.json(members);
    } catch (error) {
      console.error("Error fetching team members:", error);
      res.status(500).json({ error: "Failed to fetch team members" });
    }
  });

  // Add a new member to a team (directly, not via invitation)
  app.post("/api/teams/:id/members", requireAuth, async (req: Request, res: Response) => {
    try {
      const teamId = parseInt(req.params.id);
      const newMemberId = parseInt(req.body.userId);
      const role = req.body.role || "member";
      const userId = req.user?.id;

      // Check if team exists
      const team = await storage.getTeamById(teamId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      // Check if user is owner or admin of the team
      const membership = await storage.getTeamMember(teamId, userId!);
      if (!membership || (membership.role !== "owner" && membership.role !== "admin")) {
        return res.status(403).json({ error: "You don't have permission to add members" });
      }

      // Check if the user to be added exists
      const newMember = await storage.getUser(newMemberId);
      if (!newMember) {
        return res.status(404).json({ error: "User not found" });
      }

      // Check if user is already a member
      const existingMembership = await storage.getTeamMember(teamId, newMemberId);
      if (existingMembership) {
        return res.status(409).json({ error: "User is already a member of this team" });
      }

      const newTeamMember: InsertTeamMember = {
        teamId,
        userId: newMemberId,
        role
      };

      const addedMember = await storage.addTeamMember(newTeamMember);
      res.status(201).json(addedMember);
    } catch (error) {
      console.error("Error adding team member:", error);
      res.status(500).json({ error: "Failed to add team member" });
    }
  });

  // Update a team member's role
  app.patch("/api/teams/:teamId/members/:userId", requireAuth, async (req: Request, res: Response) => {
    try {
      const teamId = parseInt(req.params.teamId);
      const memberToUpdateId = parseInt(req.params.userId);
      const { role } = req.body;
      const currentUserId = req.user?.id!;

      // Check if team exists
      const team = await storage.getTeamById(teamId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      // Check if current user is owner or admin of the team
      const currentUserMembership = await storage.getTeamMember(teamId, currentUserId);
      if (!currentUserMembership) {
        return res.status(403).json({ error: "You are not a member of this team" });
      }

      // Only owners can change admin roles, and admins can only change regular members
      if (currentUserMembership.role !== "owner" && 
          (role === "admin" || role === "owner" || currentUserMembership.role !== "admin")) {
        return res.status(403).json({ 
          error: "You don't have permission to change this role. Only owners can change admin roles." 
        });
      }

      // Can't change the role of the team owner
      if (team.createdBy === memberToUpdateId && role !== "owner") {
        return res.status(403).json({ error: "Cannot change the role of the team owner" });
      }

      // Check if the member to update exists in the team
      const memberToUpdate = await storage.getTeamMember(teamId, memberToUpdateId);
      if (!memberToUpdate) {
        return res.status(404).json({ error: "Member not found in this team" });
      }

      // Update the member's role
      const updatedMember = await storage.updateTeamMember(teamId, memberToUpdateId, role);
      res.json(updatedMember);
    } catch (error) {
      console.error("Error updating team member:", error);
      res.status(500).json({ error: "Failed to update team member" });
    }
  });

  // Remove a member from a team
  app.delete("/api/teams/:teamId/members/:userId", requireAuth, async (req: Request, res: Response) => {
    try {
      const teamId = parseInt(req.params.teamId);
      const memberToRemoveId = parseInt(req.params.userId);
      const currentUserId = req.user?.id!;

      // Check if team exists
      const team = await storage.getTeamById(teamId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      // Can't remove the team owner
      if (team.createdBy === memberToRemoveId) {
        return res.status(403).json({ 
          error: "Cannot remove the team owner. Transfer ownership first or delete the team." 
        });
      }

      // Check permissions
      const currentUserMembership = await storage.getTeamMember(teamId, currentUserId);
      if (!currentUserMembership) {
        return res.status(403).json({ error: "You are not a member of this team" });
      }

      // Self-removal is always allowed
      if (currentUserId !== memberToRemoveId) {
        // For removing others, check if current user is owner or admin
        if (currentUserMembership.role !== "owner" && currentUserMembership.role !== "admin") {
          return res.status(403).json({ error: "Only owners and admins can remove other members" });
        }

        // Admins can't remove other admins
        const memberToRemove = await storage.getTeamMember(teamId, memberToRemoveId);
        if (memberToRemove && memberToRemove.role === "admin" && currentUserMembership.role !== "owner") {
          return res.status(403).json({ error: "Admins can't remove other admins" });
        }
      }

      const result = await storage.removeTeamMember(teamId, memberToRemoveId);
      
      if (result) {
        res.status(200).json({ message: "Member removed successfully" });
      } else {
        res.status(404).json({ error: "Member not found or already removed" });
      }
    } catch (error) {
      console.error("Error removing team member:", error);
      res.status(500).json({ error: "Failed to remove team member" });
    }
  });

  // Create a team invitation
  app.post("/api/team-invites", requireAuth, async (req: Request, res: Response) => {
    try {
      const { teamId, email } = req.body;
      const currentUserId = req.user?.id!;

      // Check if team exists
      const team = await storage.getTeamById(teamId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      // Check if user is a member with permissions
      const membership = await storage.getTeamMember(teamId, currentUserId);
      if (!membership || (membership.role !== "owner" && membership.role !== "admin")) {
        return res.status(403).json({ error: "You don't have permission to send invitations" });
      }

      // Check if user already exists
      const existingUser = await storage.getUserByEmail(email);
      if (existingUser) {
        // Check if they're already a member
        const existingMembership = await storage.getTeamMember(teamId, existingUser.id);
        if (existingMembership) {
          return res.status(409).json({ error: "User is already a member of this team" });
        }
      }

      // Check if there's a pending invitation for this email
      const pendingInvites = await storage.getPendingTeamInvites(teamId);
      const existingInvite = pendingInvites.find(invite => invite.email === email);
      
      if (existingInvite) {
        return res.status(409).json({ error: "An invitation has already been sent to this email" });
      }

      // Create the invitation
      const invite: Omit<InsertTeamInvite, "token" | "expiresAt"> = {
        teamId,
        email,
        invitedBy: currentUserId
      };

      const newInvite = await storage.createTeamInvite(invite);
      res.status(201).json(newInvite);
    } catch (error) {
      console.error("Error creating team invitation:", error);
      res.status(500).json({ error: "Failed to create team invitation" });
    }
  });

  // Get pending invites for a team
  app.get("/api/teams/:id/invites", requireAuth, async (req: Request, res: Response) => {
    try {
      const teamId = parseInt(req.params.id);
      const status = req.query.status as string || "pending";
      const currentUserId = req.user?.id!;

      // Check if team exists
      const team = await storage.getTeamById(teamId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      // Check if user is a member with permissions
      const membership = await storage.getTeamMember(teamId, currentUserId);
      if (!membership || (membership.role !== "owner" && membership.role !== "admin")) {
        return res.status(403).json({ error: "You don't have permission to view invitations" });
      }

      const invites = await storage.getPendingTeamInvites(teamId);
      res.json(invites);
    } catch (error) {
      console.error("Error fetching team invitations:", error);
      res.status(500).json({ error: "Failed to fetch team invitations" });
    }
  });

  // Delete/cancel a team invitation
  app.delete("/api/team-invites/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const inviteId = parseInt(req.params.id);
      const currentUserId = req.user?.id!;

      // Get the invite to check permissions
      const pendingInvites = await storage.getPendingTeamInvites(0); // Get all invites
      const invite = pendingInvites.find(inv => inv.id === inviteId);
      
      if (!invite) {
        return res.status(404).json({ error: "Invitation not found or already processed" });
      }

      // Check if user has permission (team admin/owner or the inviter)
      const team = await storage.getTeamById(invite.teamId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      const membership = await storage.getTeamMember(invite.teamId, currentUserId);
      if (invite.invitedBy !== currentUserId && 
          (!membership || (membership.role !== "owner" && membership.role !== "admin"))) {
        return res.status(403).json({ error: "You don't have permission to cancel this invitation" });
      }

      const result = await storage.deleteTeamInvite(inviteId);
      
      if (result) {
        res.status(200).json({ message: "Invitation cancelled successfully" });
      } else {
        res.status(500).json({ error: "Failed to cancel invitation" });
      }
    } catch (error) {
      console.error("Error cancelling team invitation:", error);
      res.status(500).json({ error: "Failed to cancel team invitation" });
    }
  });

  // Validate a team invitation token
  app.get("/api/team-invites/validate/:token", async (req: Request, res: Response) => {
    try {
      const token = req.params.token;
      const invite = await storage.getTeamInviteByToken(token);
      
      if (!invite) {
        return res.status(404).json({ error: "Invalid or expired invitation" });
      }

      // Check if invitation has expired
      if (invite.status !== "pending" || new Date() > new Date(invite.expiresAt)) {
        return res.status(410).json({ error: "Invitation has expired or already been used" });
      }

      res.json(invite);
    } catch (error) {
      console.error("Error validating team invitation:", error);
      res.status(500).json({ error: "Failed to validate team invitation" });
    }
  });

  // Accept a team invitation
  app.post("/api/team-invites/accept/:token", requireAuth, async (req: Request, res: Response) => {
    try {
      const token = req.params.token;
      const currentUserId = req.user?.id!;
      const currentUser = req.user!;

      // Validate the invitation
      const invite = await storage.getTeamInviteByToken(token);
      
      if (!invite) {
        return res.status(404).json({ error: "Invalid or expired invitation" });
      }

      // Check if invitation has expired
      if (invite.status !== "pending" || new Date() > new Date(invite.expiresAt)) {
        return res.status(410).json({ error: "Invitation has expired or already been used" });
      }

      // Check if the invitation is for the current user's email
      if (invite.email.toLowerCase() !== currentUser.email.toLowerCase()) {
        return res.status(403).json({ 
          error: "This invitation was sent to a different email address" 
        });
      }

      // Check if user is already a member
      const existingMembership = await storage.getTeamMember(invite.teamId, currentUserId);
      if (existingMembership) {
        // Mark invitation as accepted but inform user they're already a member
        await storage.updateTeamInviteStatus(invite.id, "accepted");
        return res.status(200).json({ 
          message: "You are already a member of this team",
          team: invite.team
        });
      }

      // Add user to the team
      const newMembership: InsertTeamMember = {
        teamId: invite.teamId,
        userId: currentUserId,
        role: "member"
      };
      
      const membership = await storage.addTeamMember(newMembership);
      
      // Mark invitation as accepted
      await storage.updateTeamInviteStatus(invite.id, "accepted");
      
      res.status(200).json({ 
        message: "You have successfully joined the team",
        team: invite.team,
        membership
      });
    } catch (error) {
      console.error("Error accepting team invitation:", error);
      res.status(500).json({ error: "Failed to accept team invitation" });
    }
  });

  // Reject a team invitation
  app.post("/api/team-invites/reject/:token", requireAuth, async (req: Request, res: Response) => {
    try {
      const token = req.params.token;
      const currentUser = req.user!;

      // Validate the invitation
      const invite = await storage.getTeamInviteByToken(token);
      
      if (!invite) {
        return res.status(404).json({ error: "Invalid or expired invitation" });
      }

      // Check if invitation has expired
      if (invite.status !== "pending" || new Date() > new Date(invite.expiresAt)) {
        return res.status(410).json({ error: "Invitation has expired or already been used" });
      }

      // Check if the invitation is for the current user's email
      if (invite.email.toLowerCase() !== currentUser.email.toLowerCase()) {
        return res.status(403).json({ 
          error: "This invitation was sent to a different email address" 
        });
      }

      // Mark invitation as rejected
      await storage.updateTeamInviteStatus(invite.id, "rejected");
      
      res.status(200).json({ message: "Invitation rejected successfully" });
    } catch (error) {
      console.error("Error rejecting team invitation:", error);
      res.status(500).json({ error: "Failed to reject team invitation" });
    }
  });

  // Get team tasks
  app.get("/api/teams/:id/tasks", requireAuth, async (req: Request, res: Response) => {
    try {
      const teamId = parseInt(req.params.id);
      const currentUserId = req.user?.id!;

      // Check if team exists
      const team = await storage.getTeamById(teamId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      // Check if user is a member of the team
      const membership = await storage.getTeamMember(teamId, currentUserId);
      if (!membership) {
        return res.status(403).json({ error: "You don't have access to this team" });
      }

      const tasks = await storage.getTeamTasks(teamId);
      res.json(tasks);
    } catch (error) {
      console.error("Error fetching team tasks:", error);
      res.status(500).json({ error: "Failed to fetch team tasks" });
    }
  });
}