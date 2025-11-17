const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret-in-production';

// Ensure directories exist
const uploadsDir = '/data/uploads';
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Middleware
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(uploadsDir));

// Serve static files from React build
app.use(express.static(path.join(__dirname, 'public')));

// Database setup
const db = new sqlite3.Database('/data/calendar.db', (err) => {
  if (err) {
    console.error('Error opening database:', err);
  } else {
    console.log('Connected to SQLite database');
    initDatabase();
  }
});

function initDatabase() {
  db.serialize(() => {
    // Users table
    db.run(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      display_name TEXT NOT NULL,
      color TEXT DEFAULT '#3b82f6',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Events table
    db.run(`CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      date TEXT NOT NULL,
      time TEXT,
      description TEXT,
      recurring INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )`);
    
    // Add recurring column to existing events table if it doesn't exist
    db.run(`ALTER TABLE events ADD COLUMN recurring INTEGER DEFAULT 0`, (err) => {
      if (err && !err.message.includes('duplicate column')) {
        console.error('Error adding recurring column:', err);
      }
    });

    // Journal entries table
    db.run(`CREATE TABLE IF NOT EXISTS journal_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      is_private INTEGER DEFAULT 0,
      tags TEXT,
      image_url TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )`);

    // Recipes table
    db.run(`CREATE TABLE IF NOT EXISTS recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      ingredients TEXT NOT NULL,
      instructions TEXT NOT NULL,
      tags TEXT,
      image_url TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )`);

    // Create default users if none exist
    db.get('SELECT COUNT(*) as count FROM users', [], (err, row) => {
      if (!err && row.count === 0) {
        const defaultPassword = bcrypt.hashSync('changeme', 10);
        db.run('INSERT INTO users (username, password, display_name, color) VALUES (?, ?, ?, ?)',
          ['user1', defaultPassword, 'User 1', '#3b82f6']);
        db.run('INSERT INTO users (username, password, display_name, color) VALUES (?, ?, ?, ?)',
          ['user2', defaultPassword, 'User 2', '#ec4899']);
        console.log('Created default users: user1 and user2 (password: changeme)');
      }
    });
  });
}

// File upload configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ 
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif|webp/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    if (extname && mimetype) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  }
});

// Auth middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.sendStatus(401);

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.sendStatus(403);
    req.user = user;
    next();
  });
}

// Routes

// Auth
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;

  db.get('SELECT * FROM users WHERE username = ?', [username], (err, user) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });

    bcrypt.compare(password, user.password, (err, result) => {
      if (err || !result) return res.status(401).json({ error: 'Invalid credentials' });

      const token = jwt.sign(
        { id: user.id, username: user.username, displayName: user.display_name, color: user.color },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      res.json({ token, user: { id: user.id, username: user.username, displayName: user.display_name, color: user.color } });
    });
  });
});

// Get all users
app.get('/api/users', authenticateToken, (req, res) => {
  db.all('SELECT id, username, display_name, color FROM users', [], (err, users) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    res.json(users);
  });
});

// Events - GET
app.get('/api/events', authenticateToken, (req, res) => {
  const { start, end } = req.query;
  
  if (!start || !end) {
    db.all('SELECT e.*, u.display_name, u.color FROM events e JOIN users u ON e.user_id = u.id ORDER BY date, time', [], (err, events) => {
      if (err) return res.status(500).json({ error: 'Database error' });
      res.json(events);
    });
    return;
  }

  const startDate = new Date(start);
  const endDate = new Date(end);
  const currentYear = startDate.getFullYear();

  // Get all events in the date range
  db.all(
    'SELECT e.*, u.display_name, u.color FROM events e JOIN users u ON e.user_id = u.id WHERE date >= ? AND date <= ?',
    [start, end],
    (err, normalEvents) => {
      if (err) return res.status(500).json({ error: 'Database error' });

      // Get all recurring events
      db.all(
        'SELECT e.*, u.display_name, u.color FROM events e JOIN users u ON e.user_id = u.id WHERE recurring = 1',
        [],
        (err, recurringEvents) => {
          if (err) return res.status(500).json({ error: 'Database error' });

          // Generate recurring event instances for the current year
          const recurringInstances = [];
          const recurringEventIds = new Set();
          
          recurringEvents.forEach(event => {
            recurringEventIds.add(event.id);
            const originalDate = new Date(event.date);
            const recurringDate = new Date(currentYear, originalDate.getMonth(), originalDate.getDate());
            
            // Check if this recurring instance falls within the requested range
            if (recurringDate >= startDate && recurringDate <= endDate) {
              recurringInstances.push({
                ...event,
                date: recurringDate.toISOString().split('T')[0],
                isRecurringInstance: true
              });
            }
          });

          // Filter out recurring events from normalEvents if they're being shown as instances
          const filteredNormalEvents = normalEvents.filter(event => {
            if (event.recurring === 1) {
              // Check if this event's date matches a generated instance
              const eventDate = new Date(event.date);
              const instanceDate = new Date(currentYear, eventDate.getMonth(), eventDate.getDate());
              const instanceDateStr = instanceDate.toISOString().split('T')[0];
              
              // Only show the original if it's not being displayed as an instance
              return event.date !== instanceDateStr;
            }
            return true;
          });

          // Combine filtered events and recurring instances
          const allEvents = [...filteredNormalEvents, ...recurringInstances].sort((a, b) => {
            const dateCompare = a.date.localeCompare(b.date);
            if (dateCompare !== 0) return dateCompare;
            return (a.time || '').localeCompare(b.time || '');
          });

          res.json(allEvents);
        }
      );
    }
  );
});

// Events - POST (Create)
app.post('/api/events', authenticateToken, (req, res) => {
  const { title, date, time, description, recurring } = req.body;
  const userId = req.user.id;

  db.run(
    'INSERT INTO events (user_id, title, date, time, description, recurring) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, title, date, time, description, recurring ? 1 : 0],
    function(err) {
      if (err) return res.status(500).json({ error: 'Database error' });
      
      db.get('SELECT e.*, u.display_name, u.color FROM events e JOIN users u ON e.user_id = u.id WHERE e.id = ?', 
        [this.lastID], 
        (err, event) => {
          if (err) return res.status(500).json({ error: 'Database error' });
          res.json(event);
        }
      );
    }
  );
});

// Events - PUT (Update)
app.put('/api/events/:id', authenticateToken, (req, res) => {
  const eventId = req.params.id;
  const { title, date, time, description, recurring } = req.body;
  
  db.run(
    'UPDATE events SET title = ?, date = ?, time = ?, description = ?, recurring = ? WHERE id = ? AND user_id = ?',
    [title, date, time, description, recurring ? 1 : 0, eventId, req.user.id],
    function(err) {
      if (err) return res.status(500).json({ error: 'Database error' });
      if (this.changes === 0) return res.status(404).json({ error: 'Event not found or unauthorized' });
      
      db.get('SELECT e.*, u.display_name, u.color FROM events e JOIN users u ON e.user_id = u.id WHERE e.id = ?', 
        [eventId], 
        (err, event) => {
          if (err) return res.status(500).json({ error: 'Database error' });
          res.json(event);
        }
      );
    }
  );
});

// Events - DELETE
app.delete('/api/events/:id', authenticateToken, (req, res) => {
  const eventId = req.params.id;
  
  db.run('DELETE FROM events WHERE id = ? AND user_id = ?', [eventId, req.user.id], function(err) {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (this.changes === 0) return res.status(404).json({ error: 'Event not found or unauthorized' });
    res.json({ success: true });
  });
});

// Journal Entries - GET
app.get('/api/journal', authenticateToken, (req, res) => {
  const { date } = req.query;
  let query = `SELECT j.*, u.display_name, u.color FROM journal_entries j 
               JOIN users u ON j.user_id = u.id 
               WHERE (j.is_private = 0 OR j.user_id = ?)`;
  const params = [req.user.id];

  if (date) {
    query += ' AND j.date = ?';
    params.push(date);
  }

  query += ' ORDER BY j.date DESC, j.created_at DESC';

  db.all(query, params, (err, entries) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    res.json(entries.map(e => ({ ...e, tags: e.tags ? JSON.parse(e.tags) : [] })));
  });
});

// Journal Entries - POST (Create)
app.post('/api/journal', authenticateToken, upload.single('image'), (req, res) => {
  const { title, content, date, isPrivate, tags } = req.body;
  const userId = req.user.id;
  const imageUrl = req.file ? `/uploads/${req.file.filename}` : null;
  const tagsJson = tags ? JSON.stringify(JSON.parse(tags)) : null;

  db.run(
    'INSERT INTO journal_entries (user_id, title, content, date, is_private, tags, image_url) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [userId, title, content, date, isPrivate === 'true' ? 1 : 0, tagsJson, imageUrl],
    function(err) {
      if (err) return res.status(500).json({ error: 'Database error' });
      
      db.get(
        'SELECT j.*, u.display_name, u.color FROM journal_entries j JOIN users u ON j.user_id = u.id WHERE j.id = ?',
        [this.lastID],
        (err, entry) => {
          if (err) return res.status(500).json({ error: 'Database error' });
          res.json({ ...entry, tags: entry.tags ? JSON.parse(entry.tags) : [] });
        }
      );
    }
  );
});

// Journal Entries - PUT (Update)
app.put('/api/journal/:id', authenticateToken, upload.single('image'), (req, res) => {
  const entryId = req.params.id;
  const { title, content, date, isPrivate, tags, removeImage } = req.body;
  const tagsJson = tags ? JSON.stringify(JSON.parse(tags)) : null;
  
  db.get('SELECT * FROM journal_entries WHERE id = ? AND user_id = ?', [entryId, req.user.id], (err, entry) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!entry) return res.status(404).json({ error: 'Entry not found or unauthorized' });
    
    let imageUrl = entry.image_url;
    
    if (removeImage === 'true' && entry.image_url) {
      const imagePath = path.join(uploadsDir, path.basename(entry.image_url));
      fs.unlink(imagePath, (err) => {
        if (err) console.error('Error deleting old image:', err);
      });
      imageUrl = null;
    }
    
    if (req.file) {
      if (entry.image_url) {
        const oldImagePath = path.join(uploadsDir, path.basename(entry.image_url));
        fs.unlink(oldImagePath, (err) => {
          if (err) console.error('Error deleting old image:', err);
        });
      }
      imageUrl = `/uploads/${req.file.filename}`;
    }
    
    db.run(
      'UPDATE journal_entries SET title = ?, content = ?, date = ?, is_private = ?, tags = ?, image_url = ? WHERE id = ?',
      [title, content, date, isPrivate === 'true' ? 1 : 0, tagsJson, imageUrl, entryId],
      function(err) {
        if (err) return res.status(500).json({ error: 'Database error' });
        
        db.get(
          'SELECT j.*, u.display_name, u.color FROM journal_entries j JOIN users u ON j.user_id = u.id WHERE j.id = ?',
          [entryId],
          (err, updatedEntry) => {
            if (err) return res.status(500).json({ error: 'Database error' });
            res.json({ ...updatedEntry, tags: updatedEntry.tags ? JSON.parse(updatedEntry.tags) : [] });
          }
        );
      }
    );
  });
});

// Journal Entries - DELETE
app.delete('/api/journal/:id', authenticateToken, (req, res) => {
  const entryId = req.params.id;
  
  db.get('SELECT image_url FROM journal_entries WHERE id = ? AND user_id = ?', [entryId, req.user.id], (err, entry) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!entry) return res.status(404).json({ error: 'Entry not found or unauthorized' });

    db.run('DELETE FROM journal_entries WHERE id = ?', [entryId], (err) => {
      if (err) return res.status(500).json({ error: 'Database error' });
      
      if (entry.image_url) {
        const imagePath = path.join(uploadsDir, path.basename(entry.image_url));
        fs.unlink(imagePath, (err) => {
          if (err) console.error('Error deleting image:', err);
        });
      }
      
      res.json({ success: true });
    });
  });
});

// Recipes - GET
app.get('/api/recipes', authenticateToken, (req, res) => {
  const { search, tags } = req.query;
  let query = 'SELECT r.*, u.display_name, u.color FROM recipes r JOIN users u ON r.user_id = u.id WHERE 1=1';
  const params = [];

  if (search) {
    query += ' AND (r.title LIKE ? OR r.ingredients LIKE ? OR r.instructions LIKE ?)';
    const searchTerm = `%${search}%`;
    params.push(searchTerm, searchTerm, searchTerm);
  }

  if (tags) {
    query += ' AND r.tags LIKE ?';
    params.push(`%${tags}%`);
  }

  query += ' ORDER BY r.created_at DESC';

  db.all(query, params, (err, recipes) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    res.json(recipes.map(r => ({ ...r, tags: r.tags ? JSON.parse(r.tags) : [] })));
  });
});

// Recipes - POST (Create)
app.post('/api/recipes', authenticateToken, upload.single('image'), (req, res) => {
  const { title, ingredients, instructions, tags } = req.body;
  const userId = req.user.id;
  const imageUrl = req.file ? `/uploads/${req.file.filename}` : null;
  const tagsJson = tags ? JSON.stringify(JSON.parse(tags)) : null;

  db.run(
    'INSERT INTO recipes (user_id, title, ingredients, instructions, tags, image_url) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, title, ingredients, instructions, tagsJson, imageUrl],
    function(err) {
      if (err) return res.status(500).json({ error: 'Database error' });
      
      db.get(
        'SELECT r.*, u.display_name, u.color FROM recipes r JOIN users u ON r.user_id = u.id WHERE r.id = ?',
        [this.lastID],
        (err, recipe) => {
          if (err) return res.status(500).json({ error: 'Database error' });
          res.json({ ...recipe, tags: recipe.tags ? JSON.parse(recipe.tags) : [] });
        }
      );
    }
  );
});

// Recipes - PUT (Update)
app.put('/api/recipes/:id', authenticateToken, upload.single('image'), (req, res) => {
  const recipeId = req.params.id;
  const { title, ingredients, instructions, tags, removeImage } = req.body;
  const tagsJson = tags ? JSON.stringify(JSON.parse(tags)) : null;
  
  db.get('SELECT * FROM recipes WHERE id = ? AND user_id = ?', [recipeId, req.user.id], (err, recipe) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!recipe) return res.status(404).json({ error: 'Recipe not found or unauthorized' });
    
    let imageUrl = recipe.image_url;
    
    if (removeImage === 'true' && recipe.image_url) {
      const imagePath = path.join(uploadsDir, path.basename(recipe.image_url));
      fs.unlink(imagePath, (err) => {
        if (err) console.error('Error deleting old image:', err);
      });
      imageUrl = null;
    }
    
    if (req.file) {
      if (recipe.image_url) {
        const oldImagePath = path.join(uploadsDir, path.basename(recipe.image_url));
        fs.unlink(oldImagePath, (err) => {
          if (err) console.error('Error deleting old image:', err);
        });
      }
      imageUrl = `/uploads/${req.file.filename}`;
    }
    
    db.run(
      'UPDATE recipes SET title = ?, ingredients = ?, instructions = ?, tags = ?, image_url = ? WHERE id = ?',
      [title, ingredients, instructions, tagsJson, imageUrl, recipeId],
      function(err) {
        if (err) return res.status(500).json({ error: 'Database error' });
        
        db.get(
          'SELECT r.*, u.display_name, u.color FROM recipes r JOIN users u ON r.user_id = u.id WHERE r.id = ?',
          [recipeId],
          (err, updatedRecipe) => {
            if (err) return res.status(500).json({ error: 'Database error' });
            res.json({ ...updatedRecipe, tags: updatedRecipe.tags ? JSON.parse(updatedRecipe.tags) : [] });
          }
        );
      }
    );
  });
});

// Recipes - DELETE
app.delete('/api/recipes/:id', authenticateToken, (req, res) => {
  const recipeId = req.params.id;
  
  db.get('SELECT image_url FROM recipes WHERE id = ? AND user_id = ?', [recipeId, req.user.id], (err, recipe) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!recipe) return res.status(404).json({ error: 'Recipe not found or unauthorized' });

    db.run('DELETE FROM recipes WHERE id = ?', [recipeId], (err) => {
      if (err) return res.status(500).json({ error: 'Database error' });
      
      if (recipe.image_url) {
        const imagePath = path.join(uploadsDir, path.basename(recipe.image_url));
        fs.unlink(imagePath, (err) => {
          if (err) console.error('Error deleting image:', err);
        });
      }
      
      res.json({ success: true });
    });
  });
});

// Serve React app for all other routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
});
