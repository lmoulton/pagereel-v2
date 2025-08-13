const { Pool } = require('pg');

class Database {
  constructor() {
    this.pool = null;
    this.isConnected = false;
  }

  // Initialize database connection
  async connect() {
    try {
      // Check if DATABASE_URL is provided
      if (!process.env.DATABASE_URL) {
        console.warn('⚠️  DATABASE_URL not configured - database features will be disabled');
        console.log('ℹ️  To enable database features, set DATABASE_URL in your .env file');
        this.isConnected = false;
        return null;
      }

      // Configure connection string - Render provides DATABASE_URL
      const connectionConfig = {
        connectionString: process.env.DATABASE_URL,
        // Render requires SSL in production
        ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
        // Connection pool settings optimized for Render
        max: 20, // Maximum number of clients in the pool
        idleTimeoutMillis: 30000, // Close idle clients after 30 seconds
        connectionTimeoutMillis: 2000, // Return an error after 2 seconds if connection could not be established
        maxUses: 7500, // Close a connection after it has been used this many times
      };

      this.pool = new Pool(connectionConfig);

      // Test the connection
      const client = await this.pool.connect();
      const result = await client.query('SELECT NOW()');
      client.release();

      this.isConnected = true;
      console.log('✅ PostgreSQL connected successfully');
      console.log('⏰ Database time:', result.rows[0].now);
      
      // Set up error handling
      this.pool.on('error', (err) => {
        console.error('💥 Unexpected error on idle client', err);
        this.isConnected = false;
      });

      this.pool.on('connect', () => {
        console.log('🔗 New database connection established');
      });

      this.pool.on('acquire', () => {
        console.log('🎯 Connection acquired from pool');
      });

      this.pool.on('remove', () => {
        console.log('🔄 Connection removed from pool');
      });

      return this.pool;
    } catch (error) {
      console.error('❌ PostgreSQL connection failed:', error.message);
      this.isConnected = false;
      throw error;
    }
  }

  // Get a client from the pool
  async getClient() {
    if (!this.pool || !this.isConnected) {
      throw new Error('Database not connected. Call connect() first.');
    }
    return await this.pool.connect();
  }

  // Execute a query with automatic client management
  async query(text, params) {
    if (!this.pool || !this.isConnected) {
      throw new Error('Database not connected. Call connect() first.');
    }

    const client = await this.pool.connect();
    try {
      const result = await client.query(text, params);
      return result;
    } catch (error) {
      console.error('❌ Database query error:', error);
      throw error;
    } finally {
      client.release();
    }
  }

  // Execute a transaction
  async transaction(queries) {
    if (!this.pool || !this.isConnected) {
      throw new Error('Database not connected. Call connect() first.');
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      
      const results = [];
      for (const { text, params } of queries) {
        const result = await client.query(text, params);
        results.push(result);
      }
      
      await client.query('COMMIT');
      return results;
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('❌ Transaction failed:', error);
      throw error;
    } finally {
      client.release();
    }
  }

  // Health check
  async healthCheck() {
    try {
      const result = await this.query('SELECT 1 as health');
      return {
        status: 'healthy',
        connected: this.isConnected,
        poolSize: this.pool ? this.pool.totalCount : 0,
        idleCount: this.pool ? this.pool.idleCount : 0,
        waitingCount: this.pool ? this.pool.waitingCount : 0,
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error.message,
        connected: false,
        timestamp: new Date().toISOString()
      };
    }
  }

  // Get pool statistics
  getStats() {
    if (!this.pool) {
      return { error: 'Pool not initialized' };
    }

    return {
      totalCount: this.pool.totalCount,
      idleCount: this.pool.idleCount,
      waitingCount: this.pool.waitingCount,
      connected: this.isConnected
    };
  }

  // Graceful shutdown
  async close() {
    if (this.pool) {
      console.log('🔄 Closing database connections...');
      await this.pool.end();
      this.isConnected = false;
      console.log('✅ Database connections closed');
    }
  }
}

// Create singleton instance
const database = new Database();

// Graceful shutdown handling
process.on('SIGINT', async () => {
  console.log('📡 Received SIGINT, closing database connections...');
  await database.close();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('📡 Received SIGTERM, closing database connections...');
  await database.close();
  process.exit(0);
});

module.exports = database;