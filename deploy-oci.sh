#!/usr/bin/env bash
# ==============================================================================
# PavelAI Studio — Oracle Cloud Infrastructure (OCI) Always Free Auto-Deploy
# ==============================================================================
set -euo pipefail

echo "=========================================================="
echo " PavelAI Studio — OCI Production Deployment Setup"
echo "=========================================================="

# 1. Update OS packages
echo "--> Updating system packages..."
sudo apt-get update && sudo apt-get upgrade -y
sudo apt-get install -y curl git ufw iptables-persistent ca-certificates

# 2. Configure Ubuntu firewall (OCI Ubuntu images have strict iptables by default)
echo "--> Configuring firewall rules for HTTP (80), HTTPS (443), and Studio (3000)..."
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT || true
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT || true
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 3000 -j ACCEPT || true
sudo netfilter-persistent save || true

# 3. Install Docker & Docker Compose if not present
if ! command -v docker &> /dev/null; then
    echo "--> Installing Docker Engine..."
    curl -fsSL https://get.docker.com | sh
    sudo usermod -aG docker "$USER"
    echo "Docker installed successfully."
fi

# 4. Prompt for Gemini API Key & Trusted Public Base URL if not present
if [ ! -f .env ]; then
    echo "--> Creating .env file..."
    read -rp "Enter PUBLIC_BASE_URL (e.g. https://studio.yourdomain.com or http://<IP>:3000): " PUB_URL
    read -rp "Enter GEMINI_API_KEY (leave blank if not needed yet): " API_KEY
    cat <<EOF > .env
PORT=3000
NODE_ENV=production
STUDIO_DB_PATH=/app/data/studio.sqlite
PUBLIC_BASE_URL=${PUB_URL:-http://localhost:3000}
GEMINI_API_KEY=${API_KEY}
EOF
fi

# 5. Build and launch container
echo "--> Building and starting PavelAI Studio container..."
docker compose up -d --build

echo ""
echo "=========================================================="
echo " PavelAI Studio is now deployed and running!"
echo " Health probe: http://localhost:3000/api/v6/health"
echo " Access from anywhere via: http://<YOUR_OCI_PUBLIC_IP>:3000 (or HTTPS Caddy domain)"
echo ""
echo " IMPORTANT OCI STEP:"
echo " In the Oracle Cloud Web Console, go to:"
echo " Networking -> Virtual Cloud Networks -> Your VCN -> Security Lists"
echo " -> Default Security List -> Add Ingress Rule:"
echo "   Source CIDR: 0.0.0.0/0"
echo "   IP Protocol: TCP"
echo "   Destination Port: 3000 (and 80, 443 if using domain)"
echo "=========================================================="
