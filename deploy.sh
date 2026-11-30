#!/bin/bash
# Invision Cheats Bot — deploy script for Ubuntu/Debian VPS
set -e

echo "=== Invision Cheats Bot — Deploy ==="

# 1. Install Node.js 20 LTS if not present
if ! command -v node &>/dev/null; then
    echo "[*] Instalando Node.js 20..."
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs
fi
echo "[+] Node: $(node -v)"

# 2. Install pm2 globally if not present
if ! command -v pm2 &>/dev/null; then
    echo "[*] Instalando pm2..."
    sudo npm install -g pm2
fi
echo "[+] pm2: $(pm2 -v)"

# 3. Install dependencies
echo "[*] Instalando dependencias..."
npm install --production

# 4. Open port 8080 (ufw)
if command -v ufw &>/dev/null; then
    echo "[*] Abrindo porta 8080..."
    sudo ufw allow 8080/tcp
fi

# 5. Start or restart with pm2
if pm2 describe invision-bot &>/dev/null; then
    echo "[*] Reiniciando bot..."
    pm2 restart ecosystem.config.js
else
    echo "[*] Iniciando bot..."
    pm2 start ecosystem.config.js
fi

# 6. Save pm2 process list + setup startup
pm2 save
echo "[*] Configurando auto-start..."
sudo env PATH=$PATH:$(which node) $(which pm2) startup systemd -u $USER --hp $HOME 2>/dev/null || true
pm2 save

echo ""
echo "=== Deploy concluido! ==="
echo "Comandos uteis:"
echo "  pm2 logs invision-bot    — ver logs"
echo "  pm2 restart invision-bot — reiniciar"
echo "  pm2 stop invision-bot    — parar"
echo "  pm2 monit                — monitor em tempo real"
