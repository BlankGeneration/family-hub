# Family Hub

A modern, self-hosted family organization application featuring a shared calendar, journal entries, and recipe management. Built with React and Node.js, designed for deployment on Kubernetes.

## Features

- **📅 Shared Calendar**: Create and manage family events with recurring event support
- **📝 Personal Journal**: Private and shared journal entries with image attachments
- **🍽️ Recipe Manager**: Store and organize family recipes with tags and search
- **👥 Multi-user Support**: Individual user accounts with color coding
- **📱 Responsive Design**: Works seamlessly on desktop and mobile devices
- **🔒 Privacy Controls**: Mark journal entries as private or shared

## Architecture

- **Frontend**: React 18 with modern hooks
- **Backend**: Node.js with Express
- **Database**: SQLite (persistent storage)
- **Container**: Docker multi-stage build
- **Orchestration**: Kubernetes (k3s)

## Prerequisites

- k3s cluster (or any Kubernetes cluster)
- kubectl configured to access your cluster
- Docker registry access (Docker Hub or private registry)
- (Optional) cert-manager for SSL certificates
- (Optional) Traefik ingress controller

## Quick Start

### 1. Build and Push Docker Image

```bash
# Build the Docker image
docker build -t your-registry/family-hub:latest .

# Push to your registry
docker push your-registry/family-hub:latest
```

### 2. Configure Deployment

Edit `deployment.yaml` and update the following:

- **Image**: Replace `dockerhub_username/family-hub:latest` with your image
- **Domain**: Replace `yourdomain.com` with your domain
- **JWT Secret**: Generate a secure JWT secret and update the environment variable
- **Storage**: Adjust the PVC size if needed (default: 5Gi)

### 3. Deploy to k3s

```bash
# Apply the deployment manifest
kubectl apply -f deployment.yaml

# Verify deployment
kubectl get pods -n default
kubectl get svc -n default
kubectl get ingress -n default
```

### 4. (Optional) Configure SSL with Let's Encrypt

If using cert-manager for SSL certificates:

```bash
# Apply the Let's Encrypt issuer
kubectl apply -f letsencrypt-prod.yaml
```

Update the email address in `letsencrypt-prod.yaml` before applying.

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | 3001 |
| `JWT_SECRET` | JWT signing secret | (required) |
| `NODE_ENV` | Environment mode | production |

### Default Users

The application creates two default users on first run:
- Username: `user1` / Password: `changeme`
- Username: `user2` / Password: `changeme`

**Important**: Change these passwords immediately after first login.

## Deployment Details

### Persistent Storage

The application uses a PersistentVolumeClaim for data storage:
- SQLite database: `/data/calendar.db`
- Uploaded images: `/data/uploads/`

### Service Configuration

- **Service Type**: ClusterIP (internal)
- **Port**: 80 (service) → 3001 (container)
- **Health Checks**: Liveness and readiness probes configured

### Ingress Configuration

The deployment includes Traefik ingress configuration. For other ingress controllers:
1. Remove or modify the `kubernetes.io/ingress.class` annotation
2. Adjust TLS configuration as needed

### Resource Limits

Default resource configuration:
- **Requests**: 256Mi memory, 100m CPU
- **Limits**: 512Mi memory, 500m CPU

Adjust based on your cluster capacity and usage patterns.

## File Structure

```
.
├── backend/
│   ├── server.js           # Express server and API routes
│   └── package.json        # Backend dependencies
├── frontend/
│   ├── src/
│   │   ├── App.jsx         # Main React application
│   │   ├── App.css         # Application styles
│   │   ├── index.js        # React entry point
│   │   └── index.css       # Base styles
│   ├── public/
│   │   └── index.html      # HTML template
│   └── package.json        # Frontend dependencies
├── Dockerfile              # Multi-stage build configuration
├── deployment.yaml         # Kubernetes manifests
└── letsencrypt-prod.yaml   # SSL certificate issuer
```

## API Endpoints

### Authentication
- `POST /api/login` - User login

### Events
- `GET /api/events` - Get calendar events
- `POST /api/events` - Create new event
- `PUT /api/events/:id` - Update event
- `DELETE /api/events/:id` - Delete event

### Journal
- `GET /api/journal` - Get journal entries
- `POST /api/journal` - Create new entry
- `PUT /api/journal/:id` - Update entry
- `DELETE /api/journal/:id` - Delete entry

### Recipes
- `GET /api/recipes` - Get recipes
- `POST /api/recipes` - Create new recipe
- `PUT /api/recipes/:id` - Update recipe
- `DELETE /api/recipes/:id` - Delete recipe

## Customization

### Modifying the Application

1. Update frontend code in `frontend/src/`
2. Update backend code in `backend/`
3. Rebuild and redeploy the Docker image

### Database Schema

The application automatically creates the following tables:
- `users` - User accounts
- `events` - Calendar events
- `journal_entries` - Journal entries
- `recipes` - Recipe storage

### Theming

The application uses a Google Material Design inspired theme. Modify `App.css` to customize:
- Color scheme
- Typography
- Component styles

## Backup and Recovery

### Database Backup

```bash
# Create a backup
kubectl exec -n default deployment/family-hub -- \
  sqlite3 /data/calendar.db .dump > backup.sql

# Restore from backup
kubectl exec -n default -i deployment/family-hub -- \
  sqlite3 /data/calendar.db < backup.sql
```

### File Backup

```bash
# Backup uploaded files
kubectl cp default/$(kubectl get pod -l app=family-hub -o jsonpath="{.items[0].metadata.name}"):/data/uploads ./uploads-backup
```

## Troubleshooting

### Check Application Logs

```bash
kubectl logs -n default deployment/family-hub
```

### Access Container Shell

```bash
kubectl exec -n default -it deployment/family-hub -- /bin/sh
```

### Common Issues

1. **PVC not binding**: Check storage class availability
2. **Ingress not working**: Verify ingress controller and DNS configuration
3. **Database locked**: Ensure only one replica is running
4. **Image pull errors**: Verify registry credentials

## Security Considerations

1. **Change default passwords** immediately after deployment
2. **Use strong JWT secret** - generate with `openssl rand -base64 32`
3. **Enable SSL/TLS** for production deployments
4. **Regular backups** of database and uploaded files
5. **Network policies** to restrict pod-to-pod communication (optional)
   
### Building for Production

The Dockerfile uses multi-stage builds to optimize the image size:
1. Build stage: Compiles React application
2. Production stage: Serves built frontend and runs backend

## Acknowledgments

- Built with React, Node.js, and Express
- Styled with Google Material Design principles
- Deployed on Kubernetes/k3s

---

**Note**: This is a personal/family application. Ensure proper security measures are in place before exposing to the internet.
