# Integração do Backend com tcpdump

## Objetivo

Este documento explica como o PacketHub inicia uma captura de rede, transforma a saída do `tcpdump` em registros de pacotes e disponibiliza esses dados pela API. O `tcpdump` é executado no servidor; o navegador não captura tráfego diretamente.

## Visão do fluxo

```mermaid
sequenceDiagram
    actor Usuario as Usuário autenticado
    participant Rotas as Rotas da API
    participant Controle as networkController
    participant Captura as tcpdumpProcess
    participant TCP as tcpdump
    participant Pacotes as packetModel
    participant Estado as captureModel
    participant DB as SQLite / Prisma
    participant Sessao as capturasPorUsuario

    Usuario->>Rotas: POST /api/capture/start
    Rotas->>Controle: autentica e encaminha a requisição
    Controle->>Controle: valida interface e filtro
    Controle->>Captura: iniciarTcpdump(userId, interface, filtro, limite)
    Captura->>TCP: inicia processo com argumentos validados
    TCP-->>Captura: linhas de pacotes em stdout
    Captura->>Captura: converte cada linha em metadados
    Captura->>Pacotes: cria lotes com createdByUserId = userId
    Pacotes->>DB: grava registros com origem capture
    Captura->>Estado: atualiza interface, filtro, duração e estado
    Estado->>DB: persiste estado da captura
    Usuario->>Rotas: GET /api/packetRecords
    Rotas-->>Usuario: pacotes persistidos
```

## Arquivos envolvidos

| Arquivo | Responsabilidade na integração |
| --- | --- |
| [scripts/setup.mjs](../scripts/setup.mjs) | Cria o `.env` quando necessário, gera `JWT_SECRET`, detecta uma interface e pergunta se deve habilitar o `tcpdump`. |
| [.env.example](../.env.example) | Modelo das variáveis de configuração, incluindo `TCPDUMP_ENABLED`, `TCPDUMP_INTERFACES` e `TCPDUMP_PATH`. |
| [package.json](../package.json) | Declara os comandos `npm run setup`, `npm start` e `npm run db:migrate`. |
| [src/server/server.ts](../src/server/server.ts) | Inicializa o servidor HTTP, prepara o limite de armazenamento e informa os endereços de acesso. Não inicia o `tcpdump`. |
| [src/server/routes/apiRoutes.ts](../src/server/routes/apiRoutes.ts) | Registra as rotas de captura e pacotes. As rotas abaixo de `apiRouter.use(autenticar)` exigem usuário autenticado. |
| [src/server/controllers/networkController.ts](../src/server/controllers/networkController.ts) | Valida requisições da captura, interfaces e filtros e traduz erros para respostas HTTP. |
| [src/server/infrastructure/tcpdumpProcess.ts](../src/server/infrastructure/tcpdumpProcess.ts) | Orquestra o processo filho do `tcpdump`, lê e converte a saída, controla os lotes, os limites e a parada da captura. |
| [src/server/controllers/packetController.ts](../src/server/controllers/packetController.ts) | Atende a API de registros de pacotes, incluindo a listagem dos pacotes capturados. |
| [src/server/models/packetModel.ts](../src/server/models/packetModel.ts) | Persiste pacotes no banco, marca sua origem e aplica a política de retenção. |
| [src/server/models/captureModel.ts](../src/server/models/captureModel.ts) | Lê e atualiza o estado persistido da captura. |
| [src/server/models/types.ts](../src/server/models/types.ts) | Define os formatos `Packet`, `NewPacket` e `Capture` usados entre as camadas. |
| [src/server/infrastructure/database.ts](../src/server/infrastructure/database.ts) | Conecta o Prisma ao SQLite e inicializa registros padrão quando o banco está vazio. |
| [prisma/schema.prisma](../prisma/schema.prisma) | Define os modelos `Packet`, `Capture` e `PacketStorage` usados na persistência. |
| [tests/tcpdumpProcess.test.mjs](../tests/tcpdumpProcess.test.mjs) | Testa a conversão de linhas de saída, incluindo protocolos sem decodificador específico, tráfego não IP e ICMPv6. |

## Responsabilidade por camada

### Configuração e inicialização

O setup grava as escolhas no `.env`. `TCPDUMP_ENABLED=true` habilita a funcionalidade e `TCPDUMP_INTERFACES` restringe as interfaces que podem ser selecionadas. `TCPDUMP_PATH` permite indicar o caminho do executável; se estiver vazio, o backend usa `tcpdump` pelo `PATH`.

O serviço valida novamente essas opções em tempo de execução. Uma interface precisa estar listada em `TCPDUMP_INTERFACES`, existir no sistema e seguir o formato permitido; o valor especial `any` não é aceito. Assim, a detecção do setup não substitui a validação do backend.

### API e validação

As rotas principais são:

| Método e rota | Uso |
| --- | --- |
| `GET /api/capture/options` | Retorna se a captura está habilitada, interfaces permitidas e filtros. |
| `GET /api/capture` | Retorna o estado atual da captura. |
| `POST /api/capture/start` | Inicia uma captura. O corpo contém `interface`, uma expressão `filter` opcional e `packetLimit` opcional (1–1.000). |
| `POST /api/capture/stop` | Para a captura ativa. |
| `GET /api/packetRecords` | Lista os pacotes registrados. |

Todas as rotas de captura passam pelo middleware de autenticação. O identificador do usuário autenticado é enviado às funções de início, consulta e parada, impedindo que uma conta controle o processo ativo de outra conta.

Iniciar ou parar a captura não exige HTTPS por si só: o controle pode ser feito pelo navegador autenticado em HTTP pela rede local. Use somente em redes confiáveis e não exponha a porta diretamente à Internet.

### Processo e conversão

O backend chama o executável com `spawn` e `shell: false`. A lista de argumentos é montada pelo servidor. O painel oferece algumas sugestões, mas aceita uma expressão de filtro `tcpdump` digitada livremente, com até 512 caracteres. A expressão é passada como um argumento separado ao processo, sem interpretação por shell. O limite de pacotes é validado entre 1 e 1.000.

As sugestões incluídas no painel são:

| Identificador | Expressão aplicada ao tcpdump |
| --- | --- |
| vazio (`""`) | Sem expressão adicional: todo o tráfego |
| `tcp` | `tcp` |
| `udp` | `udp` |
| `icmp or icmp6` | ICMP e ICMPv6 |
| `port 53` | DNS na porta 53 |

Os argumentos comuns incluem `-n` para evitar resolução de nomes, `-l` para saída linha a linha, `-tttt` para timestamp e `-s 96` para limitar o tamanho de captura por pacote. O backend aguarda a confirmação `listening on` antes de informar que a captura iniciou. Erros de permissão, interface inexistente ou executável ausente são tratados como falhas de inicialização.

O parser `converterLinhaTcpdump` extrai horário, origem, destino, protocolo, informação textual e tamanho informado pelo `tcpdump`. O backend armazena esses metadados; não grava um arquivo PCAP nem o conteúdo bruto completo dos pacotes.

### Persistência e encerramento

Os pacotes capturados recebem `source: "capture"` e `createdByUserId` com o identificador do usuário que iniciou o processo. O backend reúne linhas em lotes de até 50 registros e usa `createMany` dentro de uma transação Prisma.

Cada sessão interrompe o próprio processo ao atingir o limite solicitado, sem interromper capturas de outros usuários. O valor máximo é 1.000 pacotes e existe um temporizador máximo de cinco minutos por captura. O encerramento normal envia `SIGINT`; se o processo não fechar em até dois segundos, o backend tenta `SIGTERM`.

A fila de persistência da mesma sessão é aguardada antes de finalizar o estado. `finalizarCaptura` zera o processo ativo, limpa temporizadores e remove da memória interface, filtro e comando da sessão. A captura não apaga os pacotes capturados de outros usuários no logout.

A entidade global `Capture` continua armazenada no SQLite, mas o estado efetivo de capturas simultâneas é mantido em `capturasPorUsuario`. Ao reiniciar o backend, estados antigos são normalizados para inativos.

O armazenamento global possui limite de 10.000.000 bytes. Ao alcançar o limite, os registros mais antigos são removidos primeiro antes da criação de novos pacotes.

## Estado atual da integração

A implementação atual usa uma captura independente para cada usuário autenticado. Cada entrada em `capturasPorUsuario` guarda o processo, tempo de início, temporizador, pacotes pendentes, fila de persistência e limite da sessão correspondente ao `userId` do JWT.

Usuários diferentes podem iniciar processos separados, com interfaces ou filtros diferentes. A captura não é cancelada quando outra conta faz logout. Ao iniciar uma captura, o PacketHub remove registros demonstrativos antigos; os pacotes novos são associados ao usuário por meio de `createdByUserId`.

A entidade global `Capture` continua existindo no banco, mas não representa o processo ativo individual de forma completa. Ela funciona como configuração neutra do servidor e estado persistido legado. Interface, filtro, duração e processo ativo efetivo são acompanhados em memória por usuário.

## Demonstração resumida

1. Execute `npm run setup` e habilite o `tcpdump` quando perguntado.
2. Confira se a interface está presente em `TCPDUMP_INTERFACES` e se o executável tem permissões de captura.
3. Inicie o servidor com `npm start` e autentique contas diferentes no painel.
4. Escolha interfaces e filtros em cada conta; o backend inicia processos independentes associados aos respectivos `userId`.
5. Consulte os pacotes pela API ou pelo painel de cada usuário; os registros capturados ficam separados por propriedade.
6. Pare uma captura e confirme que a outra continua ativa e que os pacotes não são apagados.

> A captura enxerga o tráfego disponível para a interface e para as permissões do processo no computador servidor. Ela não captura o tráfego privado de outros dispositivos apenas por eles acessarem o site.

## Usar tcpdump diretamente no terminal

Os comandos desta seção são para diagnóstico manual no computador que executa a captura. Troque `enp3s0` pela interface correta, que pode ser consultada com `tcpdump -D` ou `ip -br addr`. Em muitas distribuições Linux, capturar pacotes exige `sudo` ou permissões específicas no executável.

Use esses exemplos somente em interfaces e redes que você administra ou tem autorização para monitorar. A captura observa apenas os pacotes que chegam à interface escolhida; em uma rede com switch, isso normalmente não inclui todo o tráfego unicast entre os outros dispositivos.

### Principais opções

| Opção | Significado |
| --- | --- |
| `-D` | Lista interfaces disponíveis para captura. |
| `-i <interface>` | Escolhe a interface de captura, por exemplo `enp3s0`; em Linux, `any` pode solicitar todas as interfaces. |
| `-n` | Evita resolver endereços e portas para nomes; `-nn` também mantém números de protocolo e serviço sem conversão. |
| `-nn` | Exibe endereços IP e portas como números, sem resolução para nomes de host ou serviço. |
| `-c 5` | Para depois de capturar cinco pacotes que correspondam ao filtro. |
| `-s 96` | Captura até 96 bytes de cada pacote, reduzindo a quantidade de conteúdo armazenado. |
| `-w arquivo.pcap` | Grava pacotes em um arquivo para análise posterior. |
| `-r arquivo.pcap` | Lê pacotes de um arquivo `.pcap`, sem iniciar uma captura ao vivo. |
| `-v`, `-vv` | Aumenta o nível de detalhes exibidos. |
| `-A` | Exibe o conteúdo dos pacotes em ASCII. |
| `-X` | Exibe o conteúdo em hexadecimal e ASCII. |

### Exemplos práticos

Listar interfaces disponíveis:

```bash
tcpdump -D
```

Capturar na interface `enp3s0` sem resolver endereços:

```bash
sudo tcpdump -i enp3s0 -n
```

Capturar em todas as interfaces usando o pseudo-dispositivo `any` (Linux):

```bash
sudo tcpdump -i any -nn
```

Esse comando é para uso manual no terminal. O backend do PacketHub não aceita `any`; ele só permite interfaces reais configuradas em `TCPDUMP_INTERFACES`.

Capturar cinco pacotes ICMP e encerrar automaticamente:

```bash
sudo tcpdump -i enp3s0 -nn -c 5 'icmp or icmp6'
```

Capturar até cinco pacotes ICMP associados a um IP específico da rede:

```bash
sudo tcpdump -i enp3s0 -nn -c 5 'icmp and host 192.168.1.25'
```

Filtrar pacotes de origem ou destino de um host:

```bash
sudo tcpdump -i enp3s0 'host 192.168.1.10' -nn
```

Filtrar tráfego TCP na porta 443 em todas as interfaces Linux:

```bash
sudo tcpdump -i any 'tcp port 443' -nn
```

Combinar filtros para observar uma origem e ignorar SSH:

```bash
sudo tcpdump -i enp3s0 -nn 'src host 192.168.1.10 and not port 22'
```

Observar os pacotes visíveis de ou para um dispositivo, sem limite de quantidade. Pressione `Ctrl+C` para parar:

```bash
sudo tcpdump -i enp3s0 -nn 'host 192.168.1.25'
```

Filtrar tráfego que corresponda a uma sub-rede privada, substituindo o exemplo pela faixa da sua LAN:

```bash
sudo tcpdump -i enp3s0 -nn 'net 192.168.1.0/24'
```

Ver somente conexões TCP destinadas ou originadas na porta 443, com limite de 20 pacotes:

```bash
sudo tcpdump -i enp3s0 -nn -c 20 'tcp port 443'
```

Salvar pacotes em arquivo para analisar depois no Wireshark ou com o próprio tcpdump:

```bash
sudo tcpdump -i enp3s0 -nn -c 100 -w captura.pcap
tcpdump -nn -r captura.pcap
```

As opções `-A` e `-X` mostram parte do conteúdo dos pacotes e podem expor dados transmitidos sem criptografia. Use-as somente em tráfego autorizado. Os filtros usam a sintaxe de expressões do `tcpdump`/libpcap. Combine condições com `and`, `or` e `not`; use aspas para que o shell passe a expressão inteira como um único argumento. Arquivos `.pcap` podem conter metadados sensíveis da rede e devem ser protegidos e removidos quando não forem mais necessários.