# Post2Clip v2 - PostgreSQL Version

> ⚠️ **This is version 2 with PostgreSQL database integration. For the original production version, see the main pagereel repository.**

## Overview

Post2Clip v2 is an enhanced version with PostgreSQL database integration, featuring persistent user storage, subscription management, and usage tracking.

## Key Features - Version 2

- 🗄️ **PostgreSQL Database** - Production-ready with connection pooling
- 👥 **User Management** - Persistent user accounts and authentication
- 📊 **Usage Tracking** - Monthly video creation limits and analytics
- 💳 **Subscription System** - Free/Pro tier management
- 🎥 **Video Creation** - FFmpeg with crossfade transitions
- 🔍 **Web Scraping** - Puppeteer-powered image extraction
- ☁️ **Render.com Ready** - Optimized for production deployment

## Database Schema

- `users` - Core user information
- `subscriptions` - Subscription tiers and status
- `subscription_limits` - Per-user limits and permissions
- `usage_tracking` - Monthly usage counters
- `videos` - Video creation history and metadata

## Quick Start

### Development Setup

1. **Clone and Install**
   ```bash
   git clone <your-repo-url> pagereel-v2
   cd pagereel-v2
   npm install
   ```

2. **Environment Setup**
   ```bash
   # Copy environment template
   cp server/.env.example server/.env
   
   # For local development without PostgreSQL:
   # Leave DATABASE_URL empty in .env file
   
   # For local PostgreSQL development:
   # DATABASE_URL=postgresql://username:password@localhost:5432/post2clip_dev
   ```

3. **Start Development Servers**
   ```bash
   # Terminal 1 - Backend (with fallback to in-memory storage)
   cd server && npm run dev:auth
   
   # Terminal 2 - Frontend
   cd client && npm run dev
   ```

### Production Deployment on Render

1. **Create PostgreSQL Service** on Render.com
2. **Create Web Service** pointing to this repository
3. **Environment Variables** (automatically set by Render):
   - `DATABASE_URL` - Provided by PostgreSQL service
   - `NODE_ENV=production`
   - `JWT_SECRET` - Set your own secure secret

4. **Build Commands**:
   - Build: `npm run build`
   - Start: `npm run start:auth`

5. **Database Migration** (first deployment only):
   ```bash
   npm run db:migrate
   ```

## API Endpoints

### Authentication
- `POST /api/auth/register` - User registration
- `POST /api/auth/login` - User login  
- `GET /api/auth/profile` - Get user profile

### Core Features
- `POST /api/scrape-images` - Extract images from URL
- `POST /api/create-video` - Create video from images
- `GET /api/status` - Server and database health

## Scripts

```bash
# Development
npm run dev:auth          # Start auth server with hot reload
npm run client:dev        # Start React development server

# Production
npm run start:auth        # Start production auth server
npm run build            # Build client for production

# Database
npm run db:migrate       # Run database migrations
npm run db:test         # Test database connection
```

## Environment Variables

```bash
# Server
NODE_ENV=production
PORT=3001

# Database (set by Render PostgreSQL service)
DATABASE_URL=postgresql://user:pass@host:port/dbname

# Authentication
JWT_SECRET=your_super_secure_secret_here
JWT_EXPIRES_IN=7d

# External Services
PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome-stable
CLIENT_URL=https://your-frontend-url.com
```

## Architecture Changes from v1

### Database Migration
- **v1**: In-memory user storage (resets on restart)
- **v2**: PostgreSQL with persistent storage and relationships

### User Management
- **v1**: Basic session storage
- **v2**: Full user accounts with subscription tiers and usage tracking

### Deployment
- **v1**: Simple Node.js deployment
- **v2**: Render.com optimized with database service integration

## Development vs Production

| Feature | Development | Production |
|---------|-------------|------------|
| Database | Fallback to memory | PostgreSQL |
| SSL | Disabled | Required |
| Logging | Verbose | Optimized |
| Connection Pool | Basic | Production tuned |

## Fallback Mode

When `DATABASE_URL` is not configured, the application automatically falls back to in-memory storage, allowing development without PostgreSQL setup.

## Contributing

1. Create feature branch from `main`
2. Make changes and test locally
3. Ensure tests pass: `npm test`
4. Submit pull request

## License

MIT License - see LICENSE file for details.

---

**Version**: 2.0.0  
**Database**: PostgreSQL  
**Deployment**: Render.com  
**Original Version**: See main pagereel repository