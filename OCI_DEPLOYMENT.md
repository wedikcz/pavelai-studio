# Nasazení PavelAI Studio na Oracle Cloud Infrastructure (OCI Always Free)

Ano, PavelAI Studio lze provozovat **100% zdarma, trvale a v plné produkční kvalitě** na bezplatném tieru Oracle Cloud Infrastructure (OCI Always Free).

---

## 1. Proč je OCI Always Free nejlepší volba?

Oracle Cloud nabízí nejštědřejší bezplatný tier na trhu, který vám nikdy nevyprší:
- **Ampere A1 Compute (ARM64)**: až **4 OCPU a 24 GB RAM** (nebo 2 OCPU + 12 GB RAM) zdarma navždy.
- **200 GB NVMe Block Storage** zdarma.
- **10 TB odchozích dat měsíčně** zdarma.
- **1 stálá veřejná IPv4 adresa** zdarma.

PavelAI Studio (Node.js 22 + SQLite + Python orchestrátor + D3 UI) na této instanci běží bleskově a spotřebuje jen zlomek dostupného výkonu.

---

## 2. Krok za krokem: Vytvoření virtuálního serveru (VM)

1. Přihlaste se do [Oracle Cloud Console](https://cloud.oracle.com/).
2. V menu přejděte na **Compute → Instances → Create Instance**.
3. Nastavte:
   - **Name**: `pavelai-studio`
   - **Image**: **Ubuntu 24.04** nebo **Ubuntu 22.04 LTS** (výchozí).
   - **Shape**: Klikněte na *Change Shape* → vyberte **Ampere (ARM)** → **VM.Standard.A1.Flex** (zvolte např. 2 OCPU a 12 GB RAM – je označeno štítkem `Always Free Eligible`).
   - **Networking**: Ponechte vytvořit výchozí VCN a ujistěte se, že je zaškrtnuto **Assign a public IPv4 address**.
   - **SSH Keys**: Stáhněte si vygenerovaný privátní klíč (`.key`), nebo vložte svůj existující veřejný SSH klíč.
4. Klikněte na **Create**. Během 1–2 minut instance naběhne a uvidíte její **Public IP Address**.

---

## 3. Zásadní krok: Povolení síťového provozu v OCI (Ingress Rules)

Oracle Cloud má dvě úrovně firewallu:
1. **Cloudový firewall (VCN Security List)**:
   - V OCI konzoli přejděte na: **Networking → Virtual Cloud Networks → vaše VCN → Security Lists → Default Security List**.
   - Klikněte na **Add Ingress Rules**:
     - **Source CIDR**: `0.0.0.0/0`
     - **IP Protocol**: `TCP`
     - **Destination Port Range**: `80, 443, 3000`
     - Klikněte na **Add Ingress Rules**.

2. **Lokální firewall v Ubuntu image (iptables)**:
   Ubuntu obrazy na OCI mají v základu striktní pravidla. Náš skript `deploy-oci.sh` je automaticky otevře, nebo stačí spustit:
   ```bash
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 3000 -j ACCEPT
   sudo netfilter-persistent save
   ```

---

## 4. Spuštění PavelAI Studio na serveru

Připojte se přes SSH:
```bash
ssh -i /cesta/k/vasemu_klici.key ubuntu@<VEREJNA_IP_OCI>
```

Stáhněte a spusťte připravený automatický instalátor:
```bash
# Naklonujte váš repozitář nebo zkopírujte kód:
git clone <URL_VRASEHO_REPOZITARE> pavelai-studio
cd pavelai-studio

# Spusťte jednokrokový deployment:
chmod +x deploy-oci.sh
./deploy-oci.sh
```

Skript provede:
1. Aktualizaci systému a instalaci Dockeru.
2. Otevření portů v lokálním firewallu.
3. Vytvoření `.env` souboru (zeptá se na `GEMINI_API_KEY`).
4. Sestavení produkčního Docker kontejneru s persistentním úložištěm pro SQLite databázi.
5. Spuštění kontejneru na pozadí s automatickým restartem po rebootu serveru.

---

## 5. Jak se připojit odkudkoli s plným HTTPS (Produkční doporučení)

### Možnost A: Přímo přes IP adresu
Otevřete v prohlížeči:
```
http://<VEREJNA_IP_OCI>:3000
```

### Možnost B: Cloudflare Tunnel (DOPORUČENO – nejbezpečnější produkční varianta)
Pokud chcete aplikaci na vlastní doméně s **automatickým HTTPS, SSL certifikátem a ochranou proti DDoS útokům zcela zdarma**:
1. Na Cloudflare (zdarma účet) přejděte do **Zero Trust → Networks → Tunnels → Create a Tunnel**.
2. Vyberte Docker nebo Linux a zkopírujte jeden příkaz, který spustíte na svém OCI serveru.
3. V nastavení tunelu nasměrujte doménu (např. `studio.vasedomena.cz`) na `http://localhost:3000`.
4. **Výhoda**: Nemusíte mít v OCI otevřené žádné příchozí porty (ani 3000, 80, 443). Tunel naváže šifrované odchozí spojení a aplikace je okamžitě dostupná odkudkoli na světě pod zabezpečeným HTTPS!

### Možnost C: Bezplatná doména DuckDNS + Caddy
Pokud nemáte vlastní doménu:
1. Zaregistrujte si zdarma subdoménu na [DuckDNS](https://www.duckdns.org/) (např. `mojestudio.duckdns.org`) a nasměrujte ji na vaši OCI veřejnou IP.
2. V souboru `Caddyfile` změňte `:80` na `mojestudio.duckdns.org`.
3. V `docker-compose.yml` odkomentujte sekci `caddy`.
4. Spusťte `docker compose up -d`. Caddy automaticky vystaví platný Let's Encrypt SSL certifikát.

---

## 6. Zálohy a správa databáze

Databáze SQLite je uložena v Docker volume `pavelai-studio-data` (uvnitř kontejneru v `/app/data/studio.sqlite`).
- Pro jednorázovou zálohu databáze:
  ```bash
  docker cp pavelai-studio:/app/data/studio.sqlite ./backup_$(date +%F).sqlite
  ```
- Pro zobrazení live logů:
  ```bash
  docker compose logs -f app
  ```
- Pro aktualizaci na novou verzi kódu:
  ```bash
  git pull && docker compose up -d --build
  ```
