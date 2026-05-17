const fs = require("fs");
const initSqlJs = require("sql.js");

/**
 * sql.js database wrapper that mimics better-sqlite3 API
 * Pure JavaScript SQLite - no native compilation needed
 * Works on any Node.js version
 */
class SqlDatabase {
  constructor(filename) {
    this.filename = filename;
    this.db = null;
    this.SQL = null;
    this.ready = false;
    this.inTransaction = false;
  }

  async initialize() {
    if (this.ready) return;
    
    this.SQL = await initSqlJs();
    
    if (fs.existsSync(this.filename)) {
      const buffer = fs.readFileSync(this.filename);
      this.db = new this.SQL.Database(buffer);
    } else {
      this.db = new this.SQL.Database();
    }
    
    this.ready = true;
  }

  save() {
    if (!this.db) return;
    const data = this.db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(this.filename, buffer);
  }

  pragma(pragma) {
    // No-op for compatibility
  }

  exec(sql) {
    if (!this.ready) throw new Error("Database not initialized. Call await db.initialize() first");
    try {
      this.db.run(sql);
      this.save();
    } catch (e) {
      console.error("SQL exec error:", e, "SQL:", sql);
      throw e;
    }
  }

  prepare(sql) {
    const db = this;
    
    return {
      run(...params) {
        if (!db.ready) throw new Error("Database not initialized");
        try {
          const stmt = db.db.prepare(sql);
          stmt.bind(params);
          stmt.step();
          stmt.free();
          if (!db.inTransaction) {
            db.save();
          }
          
          // Get last insert rowid
          const getLastIdStmt = db.db.prepare("SELECT last_insert_rowid() as id");
          getLastIdStmt.step();
          const row = getLastIdStmt.getAsObject();
          getLastIdStmt.free();
          
          return { lastInsertRowid: row.id || 0, changes: 1 };
        } catch (e) {
          console.error("SQL run error:", e);
          throw e;
        }
      },

      get(...params) {
        if (!db.ready) throw new Error("Database not initialized");
        try {
          const stmt = db.db.prepare(sql);
          stmt.bind(params);
          
          if (stmt.step()) {
            const row = stmt.getAsObject();
            stmt.free();
            return row;
          }
          stmt.free();
          return null;
        } catch (e) {
          console.error("SQL get error:", e);
          throw e;
        }
      },

      all(...params) {
        if (!db.ready) throw new Error("Database not initialized");
        try {
          const rows = [];
          const stmt = db.db.prepare(sql);
          stmt.bind(params);
          
          while (stmt.step()) {
            rows.push(stmt.getAsObject());
          }
          stmt.free();
          return rows;
        } catch (e) {
          console.error("SQL all error:", e);
          throw e;
        }
      }
    };
  }

  transaction(fn) {
    return (...args) => {
      if (!this.ready) throw new Error("Database not initialized");
      this.db.exec("BEGIN TRANSACTION");
      this.inTransaction = true;
      let result;
      try {
        result = fn(...args);
        this.db.exec("COMMIT");
        this.save();
        return result;
      } catch (e) {
        try {
          this.db.exec("ROLLBACK");
        } catch (rollbackErr) {
          console.error("SQL rollback failed:", rollbackErr);
        }
        throw e;
      } finally {
        this.inTransaction = false;
      }
    };
  }
}

module.exports = SqlDatabase;
