# Segurança e backup — Espaço Guanais

## 1. Senha do sistema
- Ao entrar com a senha padrão (`0301`) ou com uma senha fraca (menos de 8 caracteres, senha comum ou igual ao usuário), o sistema **obriga a troca** antes de liberar qualquer tela.
- O bloqueio também vale no servidor: todas as APIs respondem 403 até a senha ser trocada.

### Tentativas de login e sessão
- 5 senhas erradas seguidas bloqueiam **aquele usuário** por 15 minutos (os outros continuam entrando pelo mesmo computador). 20 erros vindos do mesmo IP bloqueiam o IP (ataque em massa).
- A sessão expira após **30 minutos sem uso** (`SESSAO_INATIVIDADE_MIN` em `api/config.php` e `INATIVIDADE_MIN` em `js/core.js`). A tela volta ao login com um aviso.
- O cookie de sessão é `HttpOnly`, `SameSite=Lax`, `Secure` quando em HTTPS, e o ID da sessão é renovado a cada login.

### HTTPS
- Quem acessa **pela rede** é redirecionado para HTTPS (`.htaccess`). O próprio computador (`localhost`) continua em HTTP.
- Rode `configurar_https.ps1` (de preferência como Administrador) para gerar um certificado válido para o nome e os IPs deste computador. Depois reinicie o Apache e instale `certificado_clinica_CA.crt` nos outros computadores/celulares (Autoridades de Certificação Raiz Confiáveis). Sem isso o navegador mostra o aviso de "não seguro", embora a conexão já seja criptografada.
- Se o IP do computador mudar, rode o script de novo (a CA é reaproveitada; não precisa reinstalar nos outros computadores).

### LGPD
- **Termo de consentimento:** texto e versão editáveis em Configurações > Dados e Backup. Cada paciente guarda data e versão do aceite; ao mudar a versão, os pacientes aparecem como pendentes. O termo pode ser impresso para assinatura.
- **Acesso ao prontuário:** a evolução clínica só é enviada ao abrir um prontuário específico, e cada abertura fica registrada na Auditoria (módulo "Prontuário", ação "Visualizar"). A exportação em massa não inclui evoluções.
- **Psicólogas** veem apenas os próprios pacientes e sessões (filtro aplicado no servidor).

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

## 5. Testes automáticos
`tests\run_tests.bat` (ou `php tests\run_tests.php`) testa login e bloqueio, cadastro com pacote e agendamento, conflito de horário, reagendamento, pagamento e recibo, registro de acesso ao prontuário, isolamento entre psicólogas, indicadores e repasse. Usa um banco **descartável** (criado e apagado a cada execução): os dados reais não são tocados. Rode antes e depois de qualquer alteração no sistema.

## 6. Backup na nuvem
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
