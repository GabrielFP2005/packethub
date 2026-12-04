/**
 * Contrato da API do PacketHub em OpenAPI 3.0.
 *
 * Fica em TypeScript (e não em YAML) para ser compilado junto do servidor e
 * não exigir um parser extra. Os campos de pacotes e nós são declarados uma
 * única vez e reaproveitados em "criar", "editar" e "ler", para o contrato não
 * divergir dele mesmo.
 *
 * Ao mudar uma rota em src/server/routes/apiRoutes.ts ou uma validação em
 * src/server/controllers/, atualize este arquivo no mesmo commit.
 * O teste tests/docs.test.mjs detecta referências quebradas e rotas GET que
 * deixaram de responder 200.
 */

const ref = (nome: string) => ({ $ref: `#/components/schemas/${nome}` });
const resposta = (nome: string) => ({ $ref: `#/components/responses/${nome}` });
const corpoJson = (schema: object) => ({ "application/json": { schema } });

const camposPacote = {
  time: { type: "string", example: "12:49:00.123" },
  src: { type: "string", example: "192.168.1.25.54321" },
  dst: { type: "string", example: "142.250.78.14.443" },
  protocol: { type: "string", example: "TCP" },
  info: {
    description: "Texto livre ou objeto JSON com o resumo do pacote.",
    oneOf: [{ type: "string" }, { type: "object", additionalProperties: true }],
    example: "TCP [S]",
  },
  size: { type: "string", example: "64 B" },
  dropped: { type: "boolean", description: "Opcional. Indica descarte medido." },
};

const camposNo = {
  host: { type: "string", example: "srv-web01" },
  ip: { type: "string", example: "192.168.1.10" },
  service: { type: "string", example: "HTTP" },
  latency: { type: "string", example: "2 ms" },
  load: { type: "string", example: "10%" },
  status: {
    type: "string",
    description: "Valores usados pelo painel: Operacional, Atenção, Indisponível.",
    example: "Operacional",
  },
};

export const openapi = {
  openapi: "3.0.3",
  info: {
    title: "PacketHub API",
    version: "1.0.0",
    description:
      "API REST do PacketHub, usada para capturar e inspecionar pacotes de rede.\n\n" +
      "**Autenticação:** todas as rotas, exceto `/auth/register` e `/auth/login`, exigem " +
      "`Authorization: Bearer <jwt>`. O token vale 1 hora e é revogado no logout. " +
      "Faça login, copie o `token` da resposta e use o botão **Authorize**.\n\n" +
      "**Formato de erro:** `{ \"error\": \"mensagem\" }`.\n\n" +
      "**Captura:** iniciar e parar a captura só é permitido a partir de `localhost` " +
      "ou por HTTPS (`403` caso contrário), e exige `TCPDUMP_ENABLED=true` no servidor (`503` caso contrário).",
  },
  servers: [{ url: "/api", description: "Servidor atual" }],
  security: [{ bearerAuth: [] }],
  tags: [
    { name: "Autenticação" },
    { name: "Pacotes" },
    { name: "Nós" },
    { name: "Captura" },
    { name: "Camadas" },
  ],
  paths: {
    "/auth/register": {
      post: {
        tags: ["Autenticação"],
        summary: "Cria uma conta e já devolve uma sessão",
        security: [],
        requestBody: { required: true, content: corpoJson(ref("Credentials")) },
        responses: {
          "201": { description: "Conta criada.", content: corpoJson(ref("Session")) },
          "400": resposta("BadRequest"),
          "409": {
            description: "Já existe uma conta com este e-mail.",
            content: corpoJson(ref("Error")),
          },
          "503": {
            description: "JWT_SECRET ausente ou com menos de 32 caracteres no servidor.",
            content: corpoJson(ref("Error")),
          },
        },
      },
    },
    "/auth/login": {
      post: {
        tags: ["Autenticação"],
        summary: "Autentica e devolve um JWT de 1 hora",
        security: [],
        requestBody: { required: true, content: corpoJson(ref("Credentials")) },
        responses: {
          "200": { description: "Sessão criada.", content: corpoJson(ref("Session")) },
          "400": resposta("BadRequest"),
          "401": {
            description: "E-mail ou senha inválidos (a mesma mensagem para os dois casos).",
            content: corpoJson(ref("Error")),
          },
        },
      },
    },
    "/auth/me": {
      get: {
        tags: ["Autenticação"],
        summary: "Devolve o usuário do token",
        responses: {
          "200": {
            description: "Usuário autenticado.",
            content: corpoJson({
              type: "object",
              properties: { user: ref("User") },
            }),
          },
          "401": resposta("Unauthorized"),
        },
      },
    },
    "/auth/logout": {
      post: {
        tags: ["Autenticação"],
        summary: "Encerra a sessão",
        description:
          "Revoga o token, para a captura em andamento e apaga os pacotes capturados " +
          "(`source = capture`). Pacotes manuais são preservados.",
        responses: {
          "204": { description: "Sessão encerrada." },
          "401": resposta("Unauthorized"),
        },
      },
    },

    "/packetRecords": {
      get: {
        tags: ["Pacotes"],
        summary: "Lista pacotes (completa ou paginada)",
        description:
          "Sem `length`, devolve a lista completa (opcionalmente filtrada por `protocol`). " +
          "Com `length`, devolve uma página no formato do DataTables.",
        parameters: [
          {
            name: "protocol",
            in: "query",
            schema: { type: "string" },
            description: "Filtra por protocolo, por exemplo `TCP`.",
          },
          {
            name: "length",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100 },
            description: "Tamanho da página. Ativa a resposta paginada. O servidor limita a 100.",
          },
          {
            name: "start",
            in: "query",
            schema: { type: "integer", minimum: 0, default: 0 },
            description: "Deslocamento (apenas na resposta paginada).",
          },
          {
            name: "draw",
            in: "query",
            schema: { type: "integer", default: 0 },
            description: "Contador devolvido sem alteração (protocolo do DataTables).",
          },
          {
            name: "search",
            in: "query",
            schema: { type: "string" },
            description: "Busca em id, tempo, origem, destino, protocolo, informação e tamanho.",
          },
          {
            name: "orderBy",
            in: "query",
            schema: {
              type: "string",
              enum: ["id", "time", "src", "dst", "protocol", "info", "size"],
              default: "time",
            },
          },
          {
            name: "direction",
            in: "query",
            schema: { type: "string", enum: ["asc", "desc"], default: "desc" },
          },
        ],
        responses: {
          "200": {
            description: "Lista de pacotes ou página de pacotes.",
            content: corpoJson({
              oneOf: [{ type: "array", items: ref("Packet") }, ref("PacketPage")],
            }),
          },
          "401": resposta("Unauthorized"),
        },
      },
      post: {
        tags: ["Pacotes"],
        summary: "Cria um pacote manual",
        description: "O pacote é gravado com `source = manual`. O campo `source` não pode ser enviado.",
        requestBody: { required: true, content: corpoJson(ref("NewPacket")) },
        responses: {
          "201": { description: "Pacote criado.", content: corpoJson(ref("Packet")) },
          "400": resposta("BadRequest"),
          "401": resposta("Unauthorized"),
        },
      },
    },
    "/packetRecords/{id}": {
      parameters: [{ $ref: "#/components/parameters/Id" }],
      get: {
        tags: ["Pacotes"],
        summary: "Busca um pacote",
        responses: {
          "200": { description: "O pacote.", content: corpoJson(ref("Packet")) },
          "401": resposta("Unauthorized"),
          "404": resposta("NotFound"),
        },
      },
      patch: {
        tags: ["Pacotes"],
        summary: "Edita campos de um pacote",
        requestBody: { required: true, content: corpoJson(ref("PacketPatch")) },
        responses: {
          "200": { description: "Pacote atualizado.", content: corpoJson(ref("Packet")) },
          "400": resposta("BadRequest"),
          "401": resposta("Unauthorized"),
          "404": resposta("NotFound"),
        },
      },
      delete: {
        tags: ["Pacotes"],
        summary: "Exclui um pacote",
        responses: {
          "200": {
            description: "Pacote excluído. O corpo é um objeto vazio.",
            content: corpoJson({ type: "object" }),
          },
          "401": resposta("Unauthorized"),
          "404": resposta("NotFound"),
        },
      },
    },

    "/nodeRecords": {
      get: {
        tags: ["Nós"],
        summary: "Lista nós cadastrados e nós observados na captura",
        description:
          "Nós descobertos automaticamente nos pacotes capturados vêm com `discovered: true`, " +
          "`status: Observado` e id `captured:<ip>`. Eles são somente leitura: " +
          "editar ou excluir esses ids responde `404`.",
        responses: {
          "200": {
            description: "Lista de nós.",
            content: corpoJson({ type: "array", items: ref("Node") }),
          },
          "401": resposta("Unauthorized"),
        },
      },
      post: {
        tags: ["Nós"],
        summary: "Cadastra um nó",
        requestBody: { required: true, content: corpoJson(ref("NewNode")) },
        responses: {
          "201": { description: "Nó criado.", content: corpoJson(ref("Node")) },
          "400": resposta("BadRequest"),
          "401": resposta("Unauthorized"),
        },
      },
    },
    "/nodeRecords/{id}": {
      parameters: [{ $ref: "#/components/parameters/Id" }],
      get: {
        tags: ["Nós"],
        summary: "Busca um nó cadastrado",
        responses: {
          "200": { description: "O nó.", content: corpoJson(ref("Node")) },
          "401": resposta("Unauthorized"),
          "404": resposta("NotFound"),
        },
      },
      patch: {
        tags: ["Nós"],
        summary: "Edita campos de um nó",
        requestBody: { required: true, content: corpoJson(ref("NodePatch")) },
        responses: {
          "200": { description: "Nó atualizado.", content: corpoJson(ref("Node")) },
          "400": resposta("BadRequest"),
          "401": resposta("Unauthorized"),
          "404": resposta("NotFound"),
        },
      },
      delete: {
        tags: ["Nós"],
        summary: "Exclui um nó",
        responses: {
          "200": {
            description: "Nó excluído. O corpo é um objeto vazio.",
            content: corpoJson({ type: "object" }),
          },
          "401": resposta("Unauthorized"),
          "404": resposta("NotFound"),
        },
      },
    },

    "/capture": {
      get: {
        tags: ["Captura"],
        summary: "Estado atual da captura",
        responses: {
          "200": { description: "Estado da captura.", content: corpoJson(ref("Capture")) },
          "401": resposta("Unauthorized"),
        },
      },
    },
    "/capture/options": {
      get: {
        tags: ["Captura"],
        summary: "Interfaces autorizadas e filtros sugeridos",
        responses: {
          "200": { description: "Opções de captura.", content: corpoJson(ref("CaptureOptions")) },
          "401": resposta("Unauthorized"),
        },
      },
    },
    "/capture/start": {
      post: {
        tags: ["Captura"],
        summary: "Inicia uma captura com tcpdump",
        description:
          "Limites: no máximo 1000 pacotes e 5 minutos. Os dados capturados são apenas metadados.",
        requestBody: { required: true, content: corpoJson(ref("CaptureStart")) },
        responses: {
          "200": { description: "Captura iniciada.", content: corpoJson(ref("Capture")) },
          "400": resposta("BadRequest"),
          "401": resposta("Unauthorized"),
          "403": {
            description: "Controle remoto exige HTTPS (use localhost no servidor ou HTTPS).",
            content: corpoJson(ref("Error")),
          },
          "503": {
            description: "Captura desativada no servidor ou o tcpdump não conseguiu iniciar.",
            content: corpoJson(ref("Error")),
          },
        },
      },
    },
    "/capture/stop": {
      post: {
        tags: ["Captura"],
        summary: "Para a captura em andamento",
        responses: {
          "200": { description: "Captura parada.", content: corpoJson(ref("Capture")) },
          "401": resposta("Unauthorized"),
          "403": {
            description: "Controle remoto exige HTTPS.",
            content: corpoJson(ref("Error")),
          },
          "503": {
            description: "Captura desativada no servidor.",
            content: corpoJson(ref("Error")),
          },
        },
      },
    },

    "/layers": {
      get: {
        tags: ["Camadas"],
        summary: "Camadas de rede e seus protocolos",
        responses: {
          "200": {
            description: "Camadas analisadas.",
            content: corpoJson({ type: "array", items: ref("NetworkLayer") }),
          },
          "401": resposta("Unauthorized"),
        },
      },
    },
  },

  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
    parameters: {
      Id: {
        name: "id",
        in: "path",
        required: true,
        schema: { type: "string" },
        example: "1",
      },
    },
    responses: {
      BadRequest: {
        description:
          "Corpo inválido: JSON malformado, campo obrigatório ausente, campo não permitido ou tipo errado.",
        content: {
          "application/json": {
            schema: ref("Error"),
            example: { error: "Campo não permitido: hacker." },
          },
        },
      },
      Unauthorized: {
        description: "Token ausente, inválido, expirado ou revogado.",
        content: {
          "application/json": {
            schema: ref("Error"),
            example: { error: "Autenticação necessária." },
          },
        },
      },
      NotFound: {
        description: "Registro não encontrado.",
        content: {
          "application/json": {
            schema: ref("Error"),
            example: { error: "Pacote não encontrado." },
          },
        },
      },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["error"],
        properties: { error: { type: "string" } },
      },
      Credentials: {
        type: "object",
        required: ["email", "password"],
        additionalProperties: false,
        properties: {
          email: { type: "string", format: "email", maxLength: 254, example: "operador@example.com" },
          password: { type: "string", minLength: 8, maxLength: 128, example: "senha-secreta-42" },
        },
      },
      User: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          email: { type: "string", format: "email" },
        },
      },
      Session: {
        type: "object",
        properties: {
          token: { type: "string", description: "JWT HS256 válido por 1 hora." },
          user: ref("User"),
        },
      },

      Packet: {
        type: "object",
        properties: {
          id: { type: "string", example: "1" },
          ...camposPacote,
          source: { type: "string", enum: ["demo", "capture", "manual"] },
        },
      },
      NewPacket: {
        type: "object",
        required: ["time", "src", "dst", "protocol", "info", "size"],
        additionalProperties: false,
        properties: camposPacote,
      },
      PacketPatch: {
        type: "object",
        additionalProperties: false,
        properties: camposPacote,
      },
      PacketPage: {
        type: "object",
        properties: {
          draw: { type: "integer" },
          data: { type: "array", items: ref("Packet") },
          recordsTotal: { type: "integer" },
          recordsFiltered: { type: "integer" },
          protocols: { type: "array", items: { type: "string" } },
        },
      },

      Node: {
        type: "object",
        properties: {
          id: { type: "string", example: "1" },
          ...camposNo,
          discovered: { type: "boolean", description: "Presente e `true` em nós observados na captura." },
        },
      },
      NewNode: {
        type: "object",
        required: ["host", "ip", "service", "latency", "load", "status"],
        additionalProperties: false,
        properties: camposNo,
      },
      NodePatch: {
        type: "object",
        additionalProperties: false,
        properties: camposNo,
      },

      Capture: {
        type: "object",
        properties: {
          interface: { type: "string", example: "enp3s0" },
          command: { type: "string" },
          duration: { type: "string", example: "00:01:30" },
          filter: { type: "string", example: "tcp" },
          active: { type: "boolean" },
        },
      },
      CaptureOptions: {
        type: "object",
        properties: {
          enabled: { type: "boolean" },
          interfaces: { type: "array", items: { type: "string" } },
          filters: {
            type: "array",
            items: {
              type: "object",
              properties: { id: { type: "string" }, label: { type: "string" } },
            },
          },
          message: { type: "string" },
        },
      },
      CaptureStart: {
        type: "object",
        required: ["interface"],
        additionalProperties: false,
        properties: {
          interface: { type: "string", description: "Deve estar em TCPDUMP_INTERFACES.", example: "enp3s0" },
          filter: {
            type: "string",
            maxLength: 512,
            description: "Expressão de filtro do tcpdump/libpcap. Vazio captura todo o tráfego.",
            example: "icmp and host 192.168.1.25",
          },
          packetLimit: {
            type: "string",
            pattern: "^\\d+$",
            description: "Número de 1 a 1000, enviado como texto. Padrão: 1000.",
            example: "100",
          },
        },
      },
      NetworkLayer: {
        type: "object",
        properties: {
          id: { type: "string", example: "transport" },
          protocols: { type: "array", items: { type: "string" }, example: ["TCP", "UDP"] },
        },
      },
    },
  },
};