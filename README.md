# PacketHub

> PacketHub é uma aplicação Web full-stack para capturar, filtrar e visualizar pacotes de rede em tempo real pelo navegador.

## Ideia, Objetivo Principal & Público-Alvo

- **Ideia & Objetivo:** oferecer uma interface Web para capturas de rede realizadas no servidor Linux, reduzindo a necessidade de interpretar diretamente comandos complexos do `tcpdump`.
- **Público-Alvo:** estudantes de redes e segurança, administradores de rede e desenvolvedores que precisam inspecionar tráfego em uma rede local.
- **Problema:** ferramentas tradicionais podem exigir terminal, interpretação técnica de comandos ou instalação de aplicações desktop; a equipe precisava de uma solução acessível pelo navegador para demonstração e operação.
- **Solução & Valor:** o PacketHub fornece autenticação, filtros de captura, tabela de pacotes, agrupamento por protocolo, nós observados, alertas, relatórios, exportação CSV e persistência SQLite.

## Benchmarking (Análise Comparativa)

| Ferramenta | Pontos fortes | Limitações | Diferencial do PacketHub |
| --- | --- | --- | --- |
| Wireshark | Inspeção profunda de protocolos e captura ampla | Aplicação desktop pesada e curva de aprendizado maior | Interface web acessível pelo navegador com fluxo operacional simplificado |
| TShark | Captura leve e adequada à automação | Exige domínio de terminal e sintaxe de filtros | Formulários visuais para captura e filtros, além de tabelas e resumos gráficos |
| Grafana | Visualização e monitoramento de métricas em tempo real | Normalmente depende de fontes e pipelines adicionais | Integra captura, persistência e apresentação em uma aplicação full-stack enxuta |
| Zabbix | Monitoramento distribuído e alertas maduros | Instalação e configuração mais complexas | Foco didático em análise de pacotes da rede local |

## Equipe

- **Andrei Laureano Cordeiro** — matrícula `20251380031` — [GitHub](https://github.com/andreilaureanoc-cpu)
- **Eduardo William Cavalcante Martins** — matrícula `20251380019` — [GitHub](https://github.com/eduardowilliam-oss)
- **Gabriel Farias Palmeira** — matrícula `20251380016` — [GitHub](https://github.com/GabrielIFP2005)

## Documentação & Recursos

- **Documentação técnica:** [Integração do backend com tcpdump](docs/integracao-backend-tcpdump.md)
- **Documentação da API:** [Swagger/OpenAPI](src/server/docs/openapi.ts) — disponível em `/docs` no ambiente de desenvolvimento e em `/openapi.json` no servidor
- **Código-fonte:** [Repositório PacketHub](https://github.com/andreilaureanoc-cpu/packethub)
- **Configuração inicial:** `.env.example`, `npm run setup` e `scripts/setup.mjs`

## Páginas da Aplicação

- `/login.html` — cadastro e autenticação
- `/index.html` — visão geral e estado da captura
- `/nodes.html` — nós monitorados e alertas
- `/packets.html` — pacotes, filtros e exportação
- `/protocols.html` — distribuição de protocolos
- `/reports.html` — métricas e relatório CSV
- `/alerts.html` — alertas da infraestrutura observada

## Tecnologias Utilizadas

- **Front-end:** HTML, CSS, TypeScript, ECMAScript Modules e componentes manipulados com DOM
- **Back-end:** Node.js e Express.js
- **Banco de dados:** SQLite com Prisma ORM e migrations
- **Autenticação:** JWT, bcrypt para novos hashes e revogação de tokens
- **Captura de rede:** `tcpdump` em ambiente Linux
- **Documentação:** Swagger/OpenAPI
- **Testes:** Node Test Runner e Supertest

## Organização do código

- `src/client/`: interface, modelos de acesso à API, views e controllers.
- `src/server/routes/`: registro das rotas REST.
- `src/server/controllers/`: validação e casos de uso da API.
- `src/server/models/`: consultas e persistência com Prisma.
- `src/server/middleware/`: autenticação JWT.
- `src/server/infrastructure/`: banco, criptografia e integração com `tcpdump`.
- `src/server/views/`: páginas HTML servidas pelo Express.
- `prisma/schema.prisma`: entidades e relacionamentos do banco.
- `prisma/migrations/`: evolução do schema Prisma.
- `tests/`: testes de API, autenticação, segurança e captura.

## Fluxos de dados

### Captura e visualização

1. O usuário autentica-se na página de login.
2. O servidor valida interface e expressão de filtro.
3. O processo `tcpdump` captura metadados na interface autorizada.
4. A aplicação converte as linhas capturadas em registros.
5. Os pacotes são associados ao usuário que iniciou a captura.
6. O front-end consulta o estado e atualiza tabelas e relatórios a cada dois segundos.

### Capturas simultâneas

Cada usuário autenticado mantém seu próprio processo, filtro, limite e estado de captura. Isso permite que clientes iniciem filtros diferentes ao mesmo tempo sem substituir a captura de outro usuário. A captura global do banco permanece apenas como estado neutro e de inicialização; o controle ativo é mantido por sessão de usuário.

### Persistência e acesso

O Prisma persiste usuários, tokens revogados, tokens de redefinição, pacotes, nós, camadas, configurações de captura e armazenamento. Os registros não capturados podem ser criados manualmente pelo usuário autenticado.

Consultas de pacotes e nós por usuário recebem o identificador da sessão autenticada. Operações por ID verificam propriedade antes de editar, consultar ou excluir.

## Funcionalidades Implementadas

- [x] Cadastro, login, logout e proteção das rotas da API por JWT
- [x] Hash bcrypt para novas senhas e compatibilidade temporária com hashes scrypt existentes
- [x] Isolamento de pacotes e nós entre usuários
- [x] Captura real opcional via `tcpdump`
- [x] Filtros predefinidos e filtros personalizados validados
- [x] Capturas simultâneas com estado independente por usuário
- [x] Dashboard, nós, pacotes, protocolos, alertas e relatórios
- [x] Busca, filtros por protocolo e exportação CSV
- [x] Descoberta automática de nós a partir dos pacotes capturados
- [x] Swagger/OpenAPI em `/docs` e `/openapi.json`
- [x] Limite de armazenamento e retenção de registros
- [x] Testes automatizados de API, autenticação e segurança

## Estratégia para Dados Reais

- **Coleta:** `tcpdump` executado no servidor Linux em uma interface autorizada.
- **Processamento:** parsing das linhas capturadas em metadados resumidos, sem armazenamento do payload completo.
- **Persistência:** SQLite administrado pelo Prisma ORM.
- **Visualização:** API Express consumida pelo front-end em TypeScript.
- **Limites:** até 1.000 pacotes por captura individual e cinco minutos de duração máxima.
- **Evolução:** PostgreSQL e atualização em tempo real por SSE ou WebSockets podem ser utilizados caso o projeto cresça além de uma rede local ou do SQLite.

## Testes

```bash
npm test
npm run typecheck
```

A suíte inclui testes de cadastro e login, JWT, rotas protegidas, CRUD, migrations, retenção de pacotes, estatísticas, isolamento entre usuários, segurança, documentação OpenAPI e integração com `tcpdump`.

## Executar localmente

### 1. Atualize o sistema

Em distribuições Ubuntu ou Debian:

```bash
sudo apt update
sudo apt upgrade -y
```

### 2. Instale os pacotes do sistema

Os pacotes abaixo são necessários para o servidor e para o suporte à configuração da rede:

```bash
sudo apt install -y git curl openssl iproute2
```

Para habilitar a captura real de pacotes, instale também:

```bash
sudo apt install -y tcpdump libcap2-bin
```

Se você não quiser usar a captura real, pode manter o `tcpdump` desabilitado no `.env`; os demais recursos da aplicação continuam disponíveis.

### 3. Instale o Node.js e o npm

O projeto exige Node.js 22.5 ou superior. Instale o NVM e use uma versão compatível:

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
exec bash
nvm install 24
nvm use 24
```

Confirme as versões:

```bash
node --version
npm --version
```

### 4. Baixe o projeto

```bash
git clone https://github.com/andreilaureanoc-cpu/packethub.git
cd packethub
```

### 5. Instale as dependências npm

Na pasta do projeto, execute:

```bash
npm install
```

Esse comando instala as dependências declaradas em `package.json`, incluindo Express, Prisma, JWT, bcrypt, Helmet e as ferramentas de testes.

### 6. Gere o arquivo de configuração

```bash
npm run setup
```

Esse comando cria o `.env` a partir de `.env.example`, gera o `JWT_SECRET` quando necessário, detecta uma interface de rede e pergunta se a captura via `tcpdump` deve ser habilitada.

### 7. Inicie o servidor

```bash
npm start
```

Acesse:

```text
http://localhost:8080/login.html
```

Para instalar e iniciar tudo novamente em uma máquina nova, os passos principais são:

```bash
sudo apt update
sudo apt install -y git curl openssl iproute2 tcpdump libcap2-bin
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
exec bash
nvm install 24
nvm use 24
git clone https://github.com/andreilaureanoc-cpu/packethub.git
cd packethub
npm install
npm run setup
npm start
```

### Configuração do `.env`

O arquivo `.env` pode ser revisado após o comando `npm run setup`:

```env
PORT=8080
DATABASE_URL=file:../data/packethub.sqlite
JWT_SECRET=SEGREDO_COM_PELO_MENOS_32_CARACTERES
TCPDUMP_ENABLED=false
TCPDUMP_INTERFACES=
TCPDUMP_PATH=tcpdump
TRUST_PROXY=false
```

- `PORT`: porta HTTP usada pelo servidor.
- `DATABASE_URL`: localização do banco SQLite.
- `JWT_SECRET`: segredo usado para assinar os JWTs.
- `TCPDUMP_ENABLED`: habilita ou desabilita a captura real.
- `TCPDUMP_INTERFACES`: lista de interfaces autorizadas, separadas por vírgula.
- `TCPDUMP_PATH`: executável usado pelo servidor.
- `TRUST_PROXY`: deve permanecer `false` fora de um proxy reverso configurado.

O servidor não aceita a interface `any`. Informe somente uma interface existente no sistema, como `eth0`, `enp3s0` ou `wlp2s0`.

### Habilitar a captura real

Instale as permissões necessárias e confirme o resultado:

```bash
sudo setcap cap_net_raw,cap_net_admin=eip /usr/bin/tcpdump
getcap /usr/bin/tcpdump
```

Depois, configure no `.env`:

```env
TCPDUMP_ENABLED=true
TCPDUMP_INTERFACES=INTERFACE_DETECTADA
```

Em seguida, reinicie o servidor:

```bash
npm start
```

Para testar tráfego em outro terminal:

```bash
ping 127.0.0.1
curl https://example.com
```

### Comandos úteis

```bash
npm run build:watch
npm run start:watch
npm run db:migrate
npm test
npm run typecheck
```

Os dados persistidos ficam em `data/packethub.sqlite`. O Prisma usa `prisma/schema.prisma` e aplica migrations em `prisma/migrations/`.
