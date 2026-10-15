# Segurança e backup — Espaço Guanais

## 1. Senha do sistema
- Ao entrar com a senha padrão (`0301`) ou com uma senha fraca (menos de 8 caracteres, senha comum ou igual ao usuário), o sistema **obriga a troca** antes de liberar qualquer tela.
- O bloqueio também vale no servidor: todas as APIs respondem 403 até a senha ser trocada.

## 2. Senha do MySQL
O MySQL do XAMPP vem com `root` sem senha. Para definir uma senha:

```
powershell -ExecutionPolicy Bypass -File definir_senha_mysql.ps1
```

O script:
- aplica a senha ao `root` do MySQL;
- grava `api/config.local.php` (lido pelo `config.php` e pelo `install.php`);
- grava `api/mysql_backup.cnf` (lido pelo `backup.bat` e pelo `iniciar-guanais.ps1`);
- faz o phpMyAdmin pedir login (backup em `C:\xampp\phpMyAdmin\config.inc.php.bak-guanais`).

Os dois arquivos de credenciais estão no `.gitignore` e bloqueados para acesso web pelo `.htaccess`.
**Guarde a senha em local seguro:** sem ela, só é possível recuperar o acesso pelo procedimento de redefinição do MySQL.

## 3. Arquivos bloqueados na web (`.htaccess`)
- `testador_completo.php`, `test_sistema.php`, `seed_demo.php`, `copia.html`, `api/install.php`, `api/update_db.php`, `api/manutencao-local.php` — continuam funcionando pelo terminal (`php arquivo.php`).
- Arquivos `.sql`, `.bat`, `.ps1`, `.txt`, `.zip`, `.md`, `.cnf` e as pastas `sql/`, `docs/`, `output/`, `.git/`.
- Exceção: `.guanais-start-id.txt`, usado pelo iniciador para confirmar o Apache.

> O `.htaccess` só vale no Apache (XAMPP). O servidor embutido do PHP (`php -S`) ignora essas regras.

## 4. Documentos dos pacientes (LGPD)
- `uploads/pacientes/` não é acessível diretamente; os arquivos são entregues por `api/arquivos.php?download=ID`, que exige login e permissão de visualizar pacientes.
- Em toda a pasta `uploads/` nenhum script é executado.
- Fotos de perfil (`uploads/perfis/`) continuam públicas, pois aparecem nas telas.

## 5. Backup na nuvem
Tudo é configurado em **Configurações > Backup na Nuvem** (somente usuários do tipo administrador):
- **Destinos:** pastas OneDrive / Google Drive detectadas no computador, ou qualquer outra pasta (HD externo, OneDrive da empresa). Em cada uma é criada a subpasta `Backups_Sistema_Guanais`. O aplicativo OneDrive/Google Drive precisa estar aberto e conectado à conta — é ele quem envia para a nuvem.
- **Agendamento diário** no horário escolhido. Ao ligar, o sistema cria a tarefa "Backup Sistema Guanais" no Windows (roda a cada 30 min e faz o backup uma vez por dia, a partir do horário). Se o Apache rodar como serviço e não conseguir criar a tarefa, rode `agendar_backup.bat` como administrador.
- **Senha do backup:** opcional, criptografa o `.zip` com AES-256. Sem a senha não é possível restaurar.
- **Retenção:** backups mais antigos que N dias são apagados em todos os destinos.
- **Fazer backup agora**, histórico da última execução e download dos backups locais.

Arquivos: `api/backup_lib.php` (lógica), `api/backup.php` (API admin), `api/backup_agendado.php` (agendador, só terminal), `api/backup.local.json` (configuração desta máquina — fora do git e bloqueado na web). `backup.bat` dispara um backup imediato com as mesmas configurações. Backups locais ficam em `C:\xampp\backups\Sistema_Guanais`.

**Restaurar:** abra o `.zip` (com a senha, se houver — 7-Zip suporta AES) e importe o `.sql`:
```
C:\xampp\mysql\bin\mysql.exe -u root -p espaco_guanais < espaco_guanais_AAAA-MM-DD_HHMMSS.sql
```
Teste a restauração de vez em quando: um backup nunca restaurado não é garantia.
