import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import { Express } from "express";
import session from "express-session";
import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { storage } from "./storage";
import { User as SelectUser } from "@shared/schema";

declare global {
  namespace Express {
    interface User extends SelectUser {}
  }
}

const scryptAsync = promisify(scrypt);

// Password hashing function
async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const buf = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${buf.toString("hex")}.${salt}`;
}

// Password comparison function
async function comparePasswords(supplied: string, stored: string) {
  const [hashed, salt] = stored.split(".");
  const hashedBuf = Buffer.from(hashed, "hex");
  const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
  return timingSafeEqual(hashedBuf, suppliedBuf);
}

export function setupAuth(app: Express) {
  // Create a random session secret if not provided
  const sessionSecret = process.env.SESSION_SECRET || randomBytes(32).toString("hex");
  
  // Session configuration with enhanced cookie settings for better cross-browser compatibility
  const sessionSettings: session.SessionOptions = {
    secret: sessionSecret,
    resave: true, // Changed to true to ensure session is saved on each request
    saveUninitialized: false,
    name: "todoo.sid", // Custom name to avoid conflicts with other apps
    store: storage.sessionStore,
    cookie: {
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    }
  };

  // Set up session middleware
  app.set("trust proxy", 1);
  app.use(session(sessionSettings));
  app.use(passport.initialize());
  app.use(passport.session());

  // Configure local strategy
  passport.use(
    new LocalStrategy(async (username, password, done) => {
      try {
        const user = await storage.getUserByUsername(username);
        if (!user || !(await comparePasswords(password, user.password))) {
          return done(null, false);
        } else {
          return done(null, user);
        }
      } catch (err) {
        return done(err);
      }
    }),
  );

  // Serialize and deserialize user
  passport.serializeUser((user, done) => done(null, user.id));
  passport.deserializeUser(async (id: number, done) => {
    try {
      const user = await storage.getUser(id);
      done(null, user);
    } catch (err) {
      done(err);
    }
  });

  // Register endpoint
  app.post("/api/register", async (req, res, next) => {
    try {
      const existingUser = await storage.getUserByUsername(req.body.username);
      if (existingUser) {
        return res.status(400).json({ error: "Username already exists" });
      }

      const user = await storage.createUser({
        ...req.body,
        password: await hashPassword(req.body.password),
      });

      req.login(user, (err) => {
        if (err) return next(err);
        return res.status(201).json(user);
      });
    } catch (error) {
      console.error("Registration error:", error);
      return res.status(500).json({ error: "Registration failed" });
    }
  });

  // Enhanced login endpoint with better error handling and session management
  app.post("/api/login", (req, res, next) => {
    console.log("Login attempt for user:", req.body.username);
    
    // Add cache-busting timestamp to prevent stale responses
    const timestamp = new Date().getTime();
    
    passport.authenticate("local", (err: Error | null, user: Express.User | false, info: { message: string } | undefined) => {
      if (err) {
        console.error("Authentication error:", err);
        return next(err);
      }
      
      if (!user) {
        console.log("Login failed: Invalid credentials for", req.body.username);
        return res.status(401).json({ 
          error: "Invalid credentials",
          timestamp: timestamp
        });
      }
      
      // Log successful auth before session creation
      console.log("Authentication successful for user:", user.username);
      
      // Create a new session and manually save it
      req.login(user, (loginErr: Error) => {
        if (loginErr) {
          console.error("Session creation error:", loginErr);
          return next(loginErr);
        }
        
        // Force session save to ensure cookie is set
        req.session.save((saveErr) => {
          if (saveErr) {
            console.error("Session save error:", saveErr);
            return next(saveErr);
          }
          
          // Success! Send user data with timestamp to prevent caching
          console.log("Login successful, session saved for:", user.username);
          
          // Set explicit cache control headers to prevent caching
          res.set({
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0',
            'Surrogate-Control': 'no-store'
          });
          
          return res.status(200).json({
            ...user,
            _timestamp: timestamp // Add timestamp to prevent browser caching
          });
        });
      });
    })(req, res, next);
  });

  // Enhanced logout endpoint with better cookie cleaning
  app.post("/api/logout", (req, res, next) => {
    console.log("Logout request received for user:", req.user?.username);
    
    // Store session ID for debugging
    const sessionID = req.sessionID;
    
    // Destroy the session entirely instead of just logging out
    req.session.destroy((err) => {
      if (err) {
        console.error("Session destruction error:", err);
        return next(err);
      }
      
      // Explicitly clear the session cookie
      res.clearCookie('todoo.sid');
      
      console.log(`Session destroyed successfully (${sessionID})`);
      
      // Set cache control headers
      res.set({
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      });
      
      // Return success with timestamp to prevent caching
      res.status(200).json({
        success: true,
        message: "Logged out successfully",
        timestamp: new Date().getTime()
      });
    });
  });

  // Current user endpoint with cache control and session validation
  app.get("/api/user", (req, res) => {
    // Add timestamp query parameter to prevent caching
    const timestamp = req.query._t || new Date().getTime();
    
    // Debug session ID to help with troubleshooting
    console.log("Session ID for /api/user request:", req.sessionID);
    
    if (!req.isAuthenticated()) {
      console.log("User not authenticated on /api/user");
      return res.sendStatus(401);
    }
    
    // Set cache control headers to prevent browser caching
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
      'Surrogate-Control': 'no-store'
    });
    
    // Return user data with timestamp to prevent browser caching
    res.json({
      ...req.user,
      _timestamp: timestamp
    });
  });

  // Enhanced Google Auth endpoint with improved error handling and cache busting
  app.post("/api/google-auth", async (req, res, next) => {
    try {
      console.log("Processing Google auth request with cache-busting");
      const { email, firebaseUid, displayName, photoURL } = req.body;
      
      // Validate required fields
      if (!email || !firebaseUid) {
        console.error("Google auth failed: Missing required fields");
        return res.status(400).json({ error: "Missing required fields" });
      }
      
      // Convert email to lowercase for case-insensitive matching
      const normalizedEmail = email.toLowerCase();
      console.log(`Processing Google auth for email: ${normalizedEmail}`);
      
      // Try to find existing user by email
      console.log("Checking if user already exists");
      let user = await storage.getUserByEmail(normalizedEmail) || await storage.getUserByUsername(normalizedEmail);
      
      // If user not found, create a new one
      if (!user) {
        console.log("User not found, creating new account");
        // Generate a secure password based on Firebase UID
        const randomSalt = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
        const securePassword = `${firebaseUid}-${randomSalt}`;
        
        // Create username from email (remove @ and domain part)
        const defaultUsername = displayName || email.split('@')[0];
        
        // Log creation attempt
        console.log(`Creating new user: ${defaultUsername} (${normalizedEmail})`);
        
        try {
          user = await storage.createUser({
            username: defaultUsername,
            email: normalizedEmail,
            password: await hashPassword(securePassword)
          });
          console.log("✅ Successfully created new user from Google auth:", normalizedEmail);
        } catch (createError) {
          console.error("User creation failed:", createError);
          return res.status(500).json({ error: "Failed to create user account" });
        }
      } else {
        console.log("User found, logging in:", user.username);
      }
      
      // Add timestamp for cache busting
      const timestamp = new Date().getTime();
      
      // Log the user in manually using Passport.js with explicit session saving
      req.login(user, (loginErr) => {
        if (loginErr) {
          console.error("Login session error:", loginErr);
          return next(loginErr);
        }
        
        // Force session save to ensure cookie is set properly
        req.session.save((saveErr) => {
          if (saveErr) {
            console.error("Session save error:", saveErr);
            return next(saveErr);
          }
          
          console.log("Google auth successful, session saved for:", user.username || user.email);
          
          // Set more specific cache control headers
          res.set({
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0',
            'Surrogate-Control': 'no-store'
          });
          
          // Return user data with timestamp to prevent browser caching
          return res.status(200).json({
            ...user,
            _timestamp: timestamp
          });
        });
      });
    } catch (error) {
      console.error("Google auth error:", error);
      return res.status(500).json({ error: "Authentication failed" });
    }
  });
}