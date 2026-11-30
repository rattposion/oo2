// Invision Cheats — Discord Bot
// Complete server management: verification, tickets, changelog, auth API.
// Run: npm install && npm start

const {
    Client, GatewayIntentBits, ChannelType, PermissionFlagsBits,
    SlashCommandBuilder, REST, Routes, EmbedBuilder,
    ActionRowBuilder, ButtonBuilder, ButtonStyle,
    ModalBuilder, TextInputBuilder, TextInputStyle,
} = require("discord.js");
const express = require("express");
const config = require("./config.json");

// ── Discord client ──────────────────────────────────────────────────────────
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildVoiceStates,
    ],
});

// ── State ───────────────────────────────────────────────────────────────────
const hwidBindings = new Map();      // discordId -> hwid
let userRoleId = null;               // "Invision Cheats" role
let adminRoleId = null;              // "Invision Admin" role
let logAuthChannelId = null;         // #logs-auth
let logTicketChannelId = null;       // #logs-tickets
let ticketCategoryId = null;         // TICKETS category
let ticketCounter = 0;
let voiceHubId = null;               // "➕ Criar Sala" channel id
let voiceCategoryId = null;          // VOZ category id
const tempVoiceChannels = new Map(); // channelId -> { ownerId, createdAt }

// ── Helpers ─────────────────────────────────────────────────────────────────
function log(msg) {
    const ts = new Date().toISOString().replace("T", " ").slice(0, 19);
    console.log(`[${ts}] ${msg}`);
}

async function sendLog(channelId, text) {
    if (!channelId) return;
    try {
        const ch = await client.channels.fetch(channelId);
        if (ch) await ch.send(text);
    } catch (_) {}
}

async function sendLogEmbed(channelId, embed) {
    if (!channelId) return;
    try {
        const ch = await client.channels.fetch(channelId);
        if (ch) await ch.send({ embeds: [embed] });
    } catch (_) {}
}

// ── Nuke server ─────────────────────────────────────────────────────────────
async function nukeServer(guild) {
    log("=== NUKE: Deleting all channels ===");
    const channels = guild.channels.cache.map(c => c);
    for (const ch of channels) {
        try {
            await ch.delete("Invision Cheats server rebuild");
            log(`  Deleted channel: #${ch.name}`);
        } catch (err) {
            log(`  Could not delete #${ch.name}: ${err.message}`);
        }
    }

    log("=== NUKE: Deleting custom roles ===");
    const roles = guild.roles.cache
        .filter(r => !r.managed && r.id !== guild.id && r.name !== "@everyone")
        .sort((a, b) => a.position - b.position);
    for (const role of roles.values()) {
        try {
            await role.delete("Invision Cheats server rebuild");
            log(`  Deleted role: ${role.name}`);
        } catch (err) {
            log(`  Could not delete role ${role.name}: ${err.message}`);
        }
    }
    log("=== NUKE complete ===");
}

// ── Create roles ────────────────────────────────────────────────────────────
async function createRoles(guild) {
    // Invision Admin (higher position)
    const admin = await guild.roles.create({
        name: config.admin_role_name,
        color: 0xFF4444,
        hoist: true,
        reason: "Invision Cheats setup",
    });
    adminRoleId = admin.id;
    log(`Role created: ${admin.name} (${admin.id})`);

    // Invision Cheats (user role)
    const userRole = await guild.roles.create({
        name: config.role_name,
        color: 0x00FF88,
        hoist: true,
        reason: "Invision Cheats setup",
    });
    userRoleId = userRole.id;
    log(`Role created: ${userRole.name} (${userRole.id})`);

    return { userRole, admin };
}

// ── Create server structure ─────────────────────────────────────────────────
async function createServerStructure(guild) {
    const botId = client.user.id;
    const everyoneId = guild.id;

    // ── Category: INVISION CHEATS ───────────────────────────────────────
    const catMain = await guild.channels.create({
        name: "INVISION CHEATS",
        type: ChannelType.GuildCategory,
        reason: "Invision Cheats setup",
    });
    log(`Category: ${catMain.name}`);

    // #regras
    const chRegras = await guild.channels.create({
        name: "regras",
        type: ChannelType.GuildText,
        parent: catMain.id,
        permissionOverwrites: [
            { id: everyoneId, deny: [PermissionFlagsBits.SendMessages] },
            { id: botId, allow: [PermissionFlagsBits.SendMessages] },
        ],
        reason: "Invision Cheats setup",
    });
    await chRegras.send({
        embeds: [new EmbedBuilder()
            .setTitle("📋 Regras do Servidor")
            .setColor(0x2B2D31)
            .setDescription(
                "**1.** Respeite todos os membros.\n" +
                "**2.** Nao compartilhe o loader ou arquivos do cheat.\n" +
                "**3.** Nao publique prints ou videos mostrando o cheat em servidores publicos.\n" +
                "**4.** Use apenas no seu proprio PC — HWID e vinculado.\n" +
                "**5.** Problemas tecnicos? Abra um ticket no canal de suporte.\n" +
                "**6.** Contas que violarem as regras serao banidas sem aviso."
            )
            .setFooter({ text: "Invision Cheats" })
            .setTimestamp()
        ],
    });
    log(`  #regras created + rules posted`);

    // #anuncios
    const chAnuncios = await guild.channels.create({
        name: "anuncios",
        type: ChannelType.GuildText,
        parent: catMain.id,
        permissionOverwrites: [
            { id: everyoneId, deny: [PermissionFlagsBits.SendMessages] },
            { id: botId, allow: [PermissionFlagsBits.SendMessages] },
        ],
        reason: "Invision Cheats setup",
    });
    log(`  #anuncios created`);

    // #atualizacoes (changelog)
    const chUpdates = await guild.channels.create({
        name: "atualizacoes",
        type: ChannelType.GuildText,
        parent: catMain.id,
        permissionOverwrites: [
            { id: everyoneId, deny: [PermissionFlagsBits.SendMessages] },
            { id: botId, allow: [PermissionFlagsBits.SendMessages] },
        ],
        reason: "Invision Cheats setup",
    });
    log(`  #atualizacoes created`);

    // #bate-papo
    await guild.channels.create({
        name: "bate-papo",
        type: ChannelType.GuildText,
        parent: catMain.id,
        reason: "Invision Cheats setup",
    });
    log(`  #bate-papo created`);

    // #status (shows cheat status)
    const chStatus = await guild.channels.create({
        name: "status",
        type: ChannelType.GuildText,
        parent: catMain.id,
        permissionOverwrites: [
            { id: everyoneId, deny: [PermissionFlagsBits.SendMessages] },
            { id: botId, allow: [PermissionFlagsBits.SendMessages] },
        ],
        reason: "Invision Cheats setup",
    });
    await chStatus.send({
        embeds: [new EmbedBuilder()
            .setTitle("🟢 Status do Cheat")
            .setColor(0x00FF88)
            .addFields(
                { name: "PointBlank", value: "✅ Funcionando", inline: true },
                { name: "Versao", value: config.cheat_version, inline: true },
                { name: "Ultima atualizacao", value: new Date().toLocaleDateString("pt-BR"), inline: true },
            )
            .setFooter({ text: "Atualizado automaticamente" })
            .setTimestamp()
        ],
    });
    log(`  #status created`);

    // ── Category: VERIFICAÇÃO ───────────────────────────────────────────
    const catVerify = await guild.channels.create({
        name: "VERIFICACAO",
        type: ChannelType.GuildCategory,
        reason: "Invision Cheats setup",
    });
    log(`Category: ${catVerify.name}`);

    // #verificar
    const chVerify = await guild.channels.create({
        name: "verificar",
        type: ChannelType.GuildText,
        parent: catVerify.id,
        permissionOverwrites: [
            { id: everyoneId, deny: [PermissionFlagsBits.SendMessages] },
            { id: botId, allow: [PermissionFlagsBits.SendMessages] },
        ],
        reason: "Invision Cheats setup",
    });

    const verifyEmbed = new EmbedBuilder()
        .setTitle("✅ Verificacao — Invision Cheats")
        .setColor(0x00FF88)
        .setDescription(
            "Clique no botao abaixo para se verificar e receber acesso ao loader.\n\n" +
            "Ao verificar, voce confirma que:\n" +
            "• Leu e aceita as regras do servidor\n" +
            "• Vai usar o cheat apenas no seu PC\n" +
            "• Nao vai compartilhar o loader"
        )
        .setFooter({ text: "Invision Cheats — Verificacao" });

    const verifyButton = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("btn_verify")
            .setLabel("Verificar")
            .setStyle(ButtonStyle.Success)
            .setEmoji("✅")
    );

    await chVerify.send({ embeds: [verifyEmbed], components: [verifyButton] });
    log(`  #verificar created + verify embed posted`);

    // ── Category: SUPORTE ───────────────────────────────────────────────
    const catSupport = await guild.channels.create({
        name: "SUPORTE",
        type: ChannelType.GuildCategory,
        reason: "Invision Cheats setup",
    });
    log(`Category: ${catSupport.name}`);

    // #abrir-ticket
    const chTicketOpen = await guild.channels.create({
        name: "abrir-ticket",
        type: ChannelType.GuildText,
        parent: catSupport.id,
        permissionOverwrites: [
            { id: everyoneId, deny: [PermissionFlagsBits.SendMessages] },
            { id: botId, allow: [PermissionFlagsBits.SendMessages] },
        ],
        reason: "Invision Cheats setup",
    });

    const ticketEmbed = new EmbedBuilder()
        .setTitle("🎫 Suporte — Invision Cheats")
        .setColor(0x5865F2)
        .setDescription(
            "Precisa de ajuda? Clique no botao abaixo para abrir um ticket.\n\n" +
            "**Antes de abrir:**\n" +
            "• Verifique se o Discord desktop esta aberto\n" +
            "• Verifique se o jogo esta atualizado\n" +
            "• Reinicie o loader antes de reportar um erro\n\n" +
            "Um membro da equipe ira atender seu ticket."
        )
        .setFooter({ text: "Invision Cheats — Suporte" });

    const ticketButton = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("btn_open_ticket")
            .setLabel("Abrir Ticket")
            .setStyle(ButtonStyle.Primary)
            .setEmoji("🎫")
    );

    await chTicketOpen.send({ embeds: [ticketEmbed], components: [ticketButton] });
    log(`  #abrir-ticket created + ticket embed posted`);

    // #faq
    const chFaq = await guild.channels.create({
        name: "faq",
        type: ChannelType.GuildText,
        parent: catSupport.id,
        permissionOverwrites: [
            { id: everyoneId, deny: [PermissionFlagsBits.SendMessages] },
            { id: botId, allow: [PermissionFlagsBits.SendMessages] },
        ],
        reason: "Invision Cheats setup",
    });
    await chFaq.send({
        embeds: [new EmbedBuilder()
            .setTitle("❓ Perguntas Frequentes")
            .setColor(0x5865F2)
            .addFields(
                {
                    name: "Como usar o loader?",
                    value: "1. Verifique-se no canal #verificar\n2. Baixe o loader\n3. Abra o Discord desktop\n4. Execute o loader como Administrador\n5. Abra o PointBlank\n6. Pressione INSERT no jogo para abrir o menu",
                },
                {
                    name: "HWID mismatch — o que fazer?",
                    value: "Seu acesso esta vinculado a outro PC. Abra um ticket pedindo reset de HWID.",
                },
                {
                    name: "Loader diz que nao detectou o Discord",
                    value: "Abra o Discord desktop (nao o navegador) antes de iniciar o loader.",
                },
                {
                    name: "Loader nao conecta ao servidor de autenticacao",
                    value: "Verifique sua internet. Se o problema persistir, abra um ticket.",
                },
                {
                    name: "Posso usar em mais de um PC?",
                    value: "Nao. O HWID vincula ao primeiro PC. Para trocar, peca reset a um admin.",
                },
            )
            .setFooter({ text: "Invision Cheats — FAQ" })
        ],
    });
    log(`  #faq created + FAQ posted`);

    // ── Category: TICKETS (private — only admins see) ───────────────────
    const catTickets = await guild.channels.create({
        name: "TICKETS",
        type: ChannelType.GuildCategory,
        permissionOverwrites: [
            { id: everyoneId, deny: [PermissionFlagsBits.ViewChannel] },
            { id: botId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] },
            ...(adminRoleId ? [{ id: adminRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }] : []),
        ],
        reason: "Invision Cheats setup",
    });
    ticketCategoryId = catTickets.id;
    log(`Category: ${catTickets.name} (tickets)`);

    // ── Category: LOGS (admin only) ─────────────────────────────────────
    const catLogs = await guild.channels.create({
        name: "LOGS",
        type: ChannelType.GuildCategory,
        permissionOverwrites: [
            { id: everyoneId, deny: [PermissionFlagsBits.ViewChannel] },
            { id: botId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
            ...(adminRoleId ? [{ id: adminRoleId, allow: [PermissionFlagsBits.ViewChannel] }] : []),
        ],
        reason: "Invision Cheats setup",
    });
    log(`Category: ${catLogs.name}`);

    // #logs-auth
    const chLogAuth = await guild.channels.create({
        name: "logs-auth",
        type: ChannelType.GuildText,
        parent: catLogs.id,
        reason: "Invision Cheats setup",
    });
    logAuthChannelId = chLogAuth.id;
    log(`  #logs-auth created`);

    // #logs-tickets
    const chLogTicket = await guild.channels.create({
        name: "logs-tickets",
        type: ChannelType.GuildText,
        parent: catLogs.id,
        reason: "Invision Cheats setup",
    });
    logTicketChannelId = chLogTicket.id;
    log(`  #logs-tickets created`);

    // ── Voice channels (join-to-create) ────────────────────────────────
    const catVoice = await guild.channels.create({
        name: "VOZ",
        type: ChannelType.GuildCategory,
        reason: "Invision Cheats setup",
    });
    voiceCategoryId = catVoice.id;

    const hubChannel = await guild.channels.create({
        name: "➕ Criar Sala",
        type: ChannelType.GuildVoice,
        parent: catVoice.id,
        reason: "Invision Cheats setup — hub para criar salas temporarias",
    });
    voiceHubId = hubChannel.id;
    log(`Category: VOZ + hub "Criar Sala" (${hubChannel.id})`);

    log("=== Server structure complete ===");
}

// ── Register slash commands ─────────────────────────────────────────────────
async function registerCommands() {
    const commands = [
        new SlashCommandBuilder()
            .setName("autorizar")
            .setDescription("Dar cargo Invision Cheats a um usuario")
            .addUserOption(o =>
                o.setName("usuario").setDescription("Usuario para autorizar").setRequired(true)
            ),
        new SlashCommandBuilder()
            .setName("revogar")
            .setDescription("Remover cargo Invision Cheats de um usuario")
            .addUserOption(o =>
                o.setName("usuario").setDescription("Usuario para revogar").setRequired(true)
            ),
        new SlashCommandBuilder()
            .setName("resetarhwid")
            .setDescription("Resetar HWID de um usuario")
            .addUserOption(o =>
                o.setName("usuario").setDescription("Usuario para resetar").setRequired(true)
            ),
        new SlashCommandBuilder()
            .setName("status")
            .setDescription("Ver status do bot e usuarios autorizados"),
        new SlashCommandBuilder()
            .setName("listar")
            .setDescription("Listar todos os usuarios com cargo"),
        new SlashCommandBuilder()
            .setName("atualizar")
            .setDescription("Publicar update log do cheat")
            .addStringOption(o =>
                o.setName("versao").setDescription("Versao (ex: 2.1.0)").setRequired(true)
            )
            .addStringOption(o =>
                o.setName("mudancas").setDescription("Mudancas (use | para separar linhas)").setRequired(true)
            )
            .addStringOption(o =>
                o.setName("status_cheat").setDescription("Status do cheat").setRequired(false)
                    .addChoices(
                        { name: "Funcionando", value: "funcionando" },
                        { name: "Em Manutencao", value: "manutencao" },
                        { name: "Atualizado", value: "atualizado" },
                        { name: "Detectado", value: "detectado" },
                    )
            ),
        new SlashCommandBuilder()
            .setName("anunciar")
            .setDescription("Publicar anuncio no canal de anuncios")
            .addStringOption(o =>
                o.setName("titulo").setDescription("Titulo do anuncio").setRequired(true)
            )
            .addStringOption(o =>
                o.setName("mensagem").setDescription("Conteudo do anuncio").setRequired(true)
            ),
        new SlashCommandBuilder()
            .setName("setup")
            .setDescription("Recriar servidor do zero (NUKE + rebuild)")
            .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
    ];

    const rest = new REST().setToken(config.bot_token);
    await rest.put(
        Routes.applicationGuildCommands(client.user.id, config.guild_id),
        { body: commands.map(c => c.toJSON()) },
    );
    log("Slash commands registered");
}

// ── Button interactions ─────────────────────────────────────────────────────
client.on("interactionCreate", async interaction => {
    // ── Button: Verify ──────────────────────────────────────────────────
    if (interaction.isButton() && interaction.customId === "btn_verify") {
        const member = interaction.member;
        const loaderDownloadUrl = config.loader_url || "https://invisiondma.com/public/uploads/loader.exe";
        if (member.roles.cache.has(userRoleId)) {
            return interaction.reply({
                content: `✅ Voce ja esta verificado!\n\n📥 **Download do Loader:** ${loaderDownloadUrl}\n\nExecute como **Administrador** com o Discord aberto.`,
                ephemeral: true,
            });
        }

        try {
            await member.roles.add(userRoleId, "Auto-verificacao");
            await interaction.reply({
                content: `✅ Verificado com sucesso! Voce agora tem acesso ao **Invision Cheats**.\n\n📥 **Download do Loader:** ${loaderDownloadUrl}\n\n**Como usar:**\n1. Baixe o loader acima\n2. Abra o Discord desktop\n3. Execute o loader como **Administrador**\n4. Abra o PointBlank\n5. Pressione **INSERT** no jogo para abrir o menu`,
                ephemeral: true,
            });
            await sendLogEmbed(logAuthChannelId, new EmbedBuilder()
                .setTitle("Verificacao")
                .setColor(0x00FF88)
                .setDescription(`${member.user.tag} (${member.id}) se verificou`)
                .setTimestamp()
            );
            log(`[VERIFY] ${member.user.tag} verified`);
        } catch (err) {
            await interaction.reply({
                content: "Erro ao verificar. Contate um admin.",
                ephemeral: true,
            });
            log(`[VERIFY] Error: ${err.message}`);
        }
        return;
    }

    // ── Button: Open Ticket ─────────────────────────────────────────────
    if (interaction.isButton() && interaction.customId === "btn_open_ticket") {
        const modal = new ModalBuilder()
            .setCustomId("modal_ticket")
            .setTitle("Abrir Ticket");

        const assuntoInput = new TextInputBuilder()
            .setCustomId("ticket_subject")
            .setLabel("Assunto")
            .setPlaceholder("Ex: HWID mismatch, loader nao abre, erro no jogo...")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(100);

        const descInput = new TextInputBuilder()
            .setCustomId("ticket_description")
            .setLabel("Descreva o problema")
            .setPlaceholder("Explique o que esta acontecendo...")
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(1000);

        modal.addComponents(
            new ActionRowBuilder().addComponents(assuntoInput),
            new ActionRowBuilder().addComponents(descInput),
        );

        return interaction.showModal(modal);
    }

    // ── Button: Close Ticket ────────────────────────────────────────────
    if (interaction.isButton() && interaction.customId === "btn_close_ticket") {
        const channel = interaction.channel;
        await interaction.reply("🔒 Ticket sera fechado em 5 segundos...");

        await sendLogEmbed(logTicketChannelId, new EmbedBuilder()
            .setTitle("Ticket Fechado")
            .setColor(0xFF4444)
            .setDescription(`#${channel.name} fechado por ${interaction.user.tag}`)
            .setTimestamp()
        );

        setTimeout(async () => {
            try { await channel.delete("Ticket fechado"); } catch (_) {}
        }, 5000);
        return;
    }

    // ── Modal: Ticket submit ────────────────────────────────────────────
    if (interaction.isModalSubmit() && interaction.customId === "modal_ticket") {
        const subject = interaction.fields.getTextInputValue("ticket_subject");
        const description = interaction.fields.getTextInputValue("ticket_description");
        const member = interaction.member;

        if (!ticketCategoryId) {
            return interaction.reply({ content: "Sistema de tickets nao configurado.", ephemeral: true });
        }

        // Check if user already has an open ticket
        const guild = interaction.guild;
        const existingTicket = guild.channels.cache.find(
            c => c.parentId === ticketCategoryId && c.topic && c.topic.includes(member.id)
        );
        if (existingTicket) {
            return interaction.reply({
                content: `Voce ja tem um ticket aberto: ${existingTicket}`,
                ephemeral: true,
            });
        }

        ticketCounter++;
        const ticketName = `ticket-${ticketCounter.toString().padStart(4, "0")}`;

        try {
            const ticketChannel = await guild.channels.create({
                name: ticketName,
                type: ChannelType.GuildText,
                parent: ticketCategoryId,
                topic: `Ticket de ${member.user.tag} (${member.id}) — ${subject}`,
                permissionOverwrites: [
                    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                    { id: member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles] },
                    { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] },
                    ...(adminRoleId ? [{ id: adminRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }] : []),
                ],
                reason: `Ticket aberto por ${member.user.tag}`,
            });

            const ticketEmbed = new EmbedBuilder()
                .setTitle(`🎫 Ticket #${ticketCounter}`)
                .setColor(0x5865F2)
                .addFields(
                    { name: "Aberto por", value: `${member.user.tag} (${member})`, inline: true },
                    { name: "Assunto", value: subject, inline: true },
                    { name: "Descricao", value: description },
                )
                .setTimestamp()
                .setFooter({ text: "Invision Cheats — Suporte" });

            const closeButton = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId("btn_close_ticket")
                    .setLabel("Fechar Ticket")
                    .setStyle(ButtonStyle.Danger)
                    .setEmoji("🔒")
            );

            await ticketChannel.send({ embeds: [ticketEmbed], components: [closeButton] });
            await ticketChannel.send(`${member}, um membro da equipe ira atender em breve.`);

            await interaction.reply({
                content: `🎫 Ticket criado: ${ticketChannel}`,
                ephemeral: true,
            });

            await sendLogEmbed(logTicketChannelId, new EmbedBuilder()
                .setTitle("Novo Ticket")
                .setColor(0x5865F2)
                .addFields(
                    { name: "Usuario", value: `${member.user.tag} (${member.id})` },
                    { name: "Assunto", value: subject },
                    { name: "Canal", value: `#${ticketName}` },
                )
                .setTimestamp()
            );
            log(`[TICKET] #${ticketName} opened by ${member.user.tag}: ${subject}`);

        } catch (err) {
            await interaction.reply({ content: "Erro ao criar ticket. Contate um admin.", ephemeral: true });
            log(`[TICKET] Error: ${err.message}`);
        }
        return;
    }

    // ── Slash commands ──────────────────────────────────────────────────
    if (!interaction.isChatInputCommand()) return;

    const { commandName, member } = interaction;
    const isAdmin = member.permissions.has(PermissionFlagsBits.Administrator)
        || (adminRoleId && member.roles.cache.has(adminRoleId));

    // Admin-only commands
    if (["autorizar", "revogar", "resetarhwid", "atualizar", "anunciar"].includes(commandName) && !isAdmin) {
        return interaction.reply({
            content: "Sem permissao. Precisa do cargo **" + config.admin_role_name + "** ou ser Administrador.",
            ephemeral: true,
        });
    }

    const guild = interaction.guild;

    // ── /autorizar ──────────────────────────────────────────────────────
    if (commandName === "autorizar") {
        const target = interaction.options.getMember("usuario");
        if (!target) return interaction.reply({ content: "Usuario nao encontrado.", ephemeral: true });
        if (target.roles.cache.has(userRoleId)) {
            return interaction.reply({ content: `${target.user.tag} ja possui o cargo.`, ephemeral: true });
        }
        await target.roles.add(userRoleId, `Autorizado por ${interaction.user.tag}`);
        await interaction.reply(`✅ ${target.user.tag} autorizado com **${config.role_name}**.`);
        await sendLogEmbed(logAuthChannelId, new EmbedBuilder()
            .setTitle("Autorizado")
            .setColor(0x00FF88)
            .setDescription(`${target.user.tag} (${target.id}) autorizado por ${interaction.user.tag}`)
            .setTimestamp()
        );
    }

    // ── /revogar ────────────────────────────────────────────────────────
    else if (commandName === "revogar") {
        const target = interaction.options.getMember("usuario");
        if (!target) return interaction.reply({ content: "Usuario nao encontrado.", ephemeral: true });
        if (!target.roles.cache.has(userRoleId)) {
            return interaction.reply({ content: `${target.user.tag} nao possui o cargo.`, ephemeral: true });
        }
        await target.roles.remove(userRoleId, `Revogado por ${interaction.user.tag}`);
        hwidBindings.delete(target.id);
        await interaction.reply(`❌ ${target.user.tag} teve o cargo removido.`);
        await sendLogEmbed(logAuthChannelId, new EmbedBuilder()
            .setTitle("Revogado")
            .setColor(0xFF4444)
            .setDescription(`${target.user.tag} (${target.id}) revogado por ${interaction.user.tag}`)
            .setTimestamp()
        );
    }

    // ── /resetarhwid ────────────────────────────────────────────────────
    else if (commandName === "resetarhwid") {
        const target = interaction.options.getMember("usuario");
        if (!target) return interaction.reply({ content: "Usuario nao encontrado.", ephemeral: true });
        const had = hwidBindings.delete(target.id);
        await interaction.reply(had
            ? `🔄 HWID de ${target.user.tag} resetado.`
            : `${target.user.tag} nao tinha HWID vinculado.`
        );
        await sendLogEmbed(logAuthChannelId, new EmbedBuilder()
            .setTitle("HWID Reset")
            .setColor(0xFFAA00)
            .setDescription(`${target.user.tag} (${target.id}) HWID resetado por ${interaction.user.tag}`)
            .setTimestamp()
        );
    }

    // ── /status ─────────────────────────────────────────────────────────
    else if (commandName === "status") {
        let count = 0;
        try {
            const fetched = await guild.members.fetch();
            count = fetched.filter(m => m.roles.cache.has(userRoleId)).size;
        } catch (_) {
            count = guild.members.cache.filter(m => m.roles.cache.has(userRoleId)).size;
        }
        const embed = new EmbedBuilder()
            .setTitle("Invision Cheats — Status")
            .setColor(0x00FF88)
            .addFields(
                { name: "Usuarios autorizados", value: `${count}`, inline: true },
                { name: "HWIDs vinculados", value: `${hwidBindings.size}`, inline: true },
                { name: "Cargo", value: config.role_name, inline: true },
                { name: "API", value: `Porta ${config.api_port}`, inline: true },
                { name: "Tickets abertos", value: `${guild.channels.cache.filter(c => c.parentId === ticketCategoryId).size}`, inline: true },
            )
            .setTimestamp();
        await interaction.reply({ embeds: [embed] });
    }

    // ── /listar ─────────────────────────────────────────────────────────
    else if (commandName === "listar") {
        let fetched;
        try { fetched = await guild.members.fetch(); } catch (_) { fetched = guild.members.cache; }
        const list = fetched
            .filter(m => m.roles.cache.has(userRoleId))
            .map(m => {
                const hwid = hwidBindings.get(m.id);
                return `• ${m.user.tag} (${m.id})${hwid ? ` — HWID: ${hwid.slice(0, 8)}...` : " — sem HWID"}`;
            });
        if (list.length === 0) {
            return interaction.reply({ content: "Nenhum usuario com o cargo.", ephemeral: true });
        }
        const text = list.join("\n");
        const chunks = text.match(/[\s\S]{1,1900}/g) || [text];
        await interaction.reply(`**Usuarios autorizados (${list.length}):**\n${chunks[0]}`);
        for (let i = 1; i < chunks.length; i++) {
            await interaction.followUp(chunks[i]);
        }
    }

    // ── /atualizar (changelog) ──────────────────────────────────────────
    else if (commandName === "atualizar") {
        const versao = interaction.options.getString("versao");
        const mudancasRaw = interaction.options.getString("mudancas");
        const statusCheat = interaction.options.getString("status_cheat") || "atualizado";

        const mudancas = mudancasRaw.split("|").map(s => `✅ ${s.trim()}`).join("\n");

        const statusEmoji = {
            funcionando: "🟢 Funcionando",
            manutencao: "🟡 Em Manutencao",
            atualizado: "🟢 Atualizado",
            detectado: "🔴 Detectado",
        };

        const updateEmbed = new EmbedBuilder()
            .setTitle(`📦 Atualizacao v${versao}`)
            .setColor(0x00FF88)
            .setDescription(
                `**Status:** ${statusEmoji[statusCheat] || statusCheat}\n` +
                `**Data:** ${new Date().toLocaleDateString("pt-BR")}\n\n` +
                `**Changelog:**\n${mudancas}`
            )
            .setFooter({ text: "Invision Cheats — Update Log" })
            .setTimestamp();

        // Post in #atualizacoes
        const updateChannel = guild.channels.cache.find(c => c.name === "atualizacoes");
        if (updateChannel) {
            await updateChannel.send({ embeds: [updateEmbed] });
        }

        // Update #status embed
        const statusChannel = guild.channels.cache.find(c => c.name === "status");
        if (statusChannel) {
            const messages = await statusChannel.messages.fetch({ limit: 10 });
            const statusMsg = messages.find(m => m.author.id === client.user.id);
            if (statusMsg) {
                await statusMsg.edit({
                    embeds: [new EmbedBuilder()
                        .setTitle(`${statusCheat === "detectado" ? "🔴" : statusCheat === "manutencao" ? "🟡" : "🟢"} Status do Cheat`)
                        .setColor(statusCheat === "detectado" ? 0xFF4444 : statusCheat === "manutencao" ? 0xFFAA00 : 0x00FF88)
                        .addFields(
                            { name: "PointBlank", value: statusEmoji[statusCheat] || "✅ Funcionando", inline: true },
                            { name: "Versao", value: `v${versao}`, inline: true },
                            { name: "Ultima atualizacao", value: new Date().toLocaleDateString("pt-BR"), inline: true },
                        )
                        .setFooter({ text: "Atualizado automaticamente" })
                        .setTimestamp()
                    ],
                });
            }
        }

        await interaction.reply(`✅ Update v${versao} publicado em #atualizacoes.`);
        log(`[UPDATE] v${versao} posted by ${interaction.user.tag}`);
    }

    // ── /anunciar ───────────────────────────────────────────────────────
    else if (commandName === "anunciar") {
        const titulo = interaction.options.getString("titulo");
        const mensagem = interaction.options.getString("mensagem");

        const announceEmbed = new EmbedBuilder()
            .setTitle(`📢 ${titulo}`)
            .setColor(0xFFAA00)
            .setDescription(mensagem)
            .setFooter({ text: `Publicado por ${interaction.user.tag}` })
            .setTimestamp();

        const announceChannel = guild.channels.cache.find(c => c.name === "anuncios");
        if (announceChannel) {
            await announceChannel.send({ embeds: [announceEmbed] });
            await interaction.reply(`✅ Anuncio publicado em #anuncios.`);
        } else {
            await interaction.reply({ content: "Canal #anuncios nao encontrado.", ephemeral: true });
        }
    }

    // ── /setup (nuke + rebuild) ─────────────────────────────────────────
    else if (commandName === "setup") {
        if (!member.permissions.has(PermissionFlagsBits.Administrator)) {
            return interaction.reply({ content: "Apenas administradores.", ephemeral: true });
        }
        await interaction.reply("⚠️ Recriando servidor em 5 segundos... Todos os canais e cargos serao deletados.");
        setTimeout(async () => {
            try {
                await nukeServer(guild);
                await createRoles(guild);
                await createServerStructure(guild);
                await registerCommands();
                log("=== Setup via /setup complete ===");
            } catch (err) {
                log(`Setup error: ${err.message}`);
                console.error(err);
            }
        }, 5000);
    }
});

// ── Voice: join-to-create + owner controls ──────────────────────────────────
client.on("voiceStateUpdate", async (oldState, newState) => {
    // User joined the hub channel → create temp voice channel
    if (newState.channelId === voiceHubId && newState.member) {
        const guild = newState.guild;
        const member = newState.member;

        try {
            const tempChannel = await guild.channels.create({
                name: `🔊 Sala de ${member.displayName}`,
                type: ChannelType.GuildVoice,
                parent: voiceCategoryId,
                permissionOverwrites: [
                    {
                        id: guild.id,
                        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak],
                    },
                    {
                        id: member.id,
                        allow: [
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.Connect,
                            PermissionFlagsBits.Speak,
                            PermissionFlagsBits.MoveMembers,
                            PermissionFlagsBits.MuteMembers,
                            PermissionFlagsBits.DeafenMembers,
                            PermissionFlagsBits.ManageChannels,
                        ],
                    },
                    {
                        id: client.user.id,
                        allow: [
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.ManageChannels,
                            PermissionFlagsBits.MoveMembers,
                        ],
                    },
                ],
                reason: `Sala temporaria criada por ${member.user.tag}`,
            });

            tempVoiceChannels.set(tempChannel.id, {
                ownerId: member.id,
                createdAt: Date.now(),
            });

            // Move the user to the new channel
            await member.voice.setChannel(tempChannel);

            // Send control panel as text message in a linked text chat
            const controlEmbed = new EmbedBuilder()
                .setTitle(`🔊 Sala de ${member.displayName}`)
                .setColor(0x5865F2)
                .setDescription(
                    `Dono: ${member}\n\n` +
                    "Voce tem controle total desta sala:\n" +
                    "• **Kickar** — expulsa alguem da sala\n" +
                    "• **Trancar** — impede novas entradas\n" +
                    "• **Destrancar** — permite entradas novamente\n" +
                    "• **Limite** — define limite de usuarios"
                )
                .setFooter({ text: "A sala sera deletada quando todos sairem" });

            const controlButtons = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`vc_kick_${tempChannel.id}`)
                    .setLabel("Kickar")
                    .setStyle(ButtonStyle.Danger)
                    .setEmoji("👢"),
                new ButtonBuilder()
                    .setCustomId(`vc_lock_${tempChannel.id}`)
                    .setLabel("Trancar")
                    .setStyle(ButtonStyle.Secondary)
                    .setEmoji("🔒"),
                new ButtonBuilder()
                    .setCustomId(`vc_unlock_${tempChannel.id}`)
                    .setLabel("Destrancar")
                    .setStyle(ButtonStyle.Secondary)
                    .setEmoji("🔓"),
                new ButtonBuilder()
                    .setCustomId(`vc_limit_${tempChannel.id}`)
                    .setLabel("Limite")
                    .setStyle(ButtonStyle.Secondary)
                    .setEmoji("👥"),
            );

            await tempChannel.send({ embeds: [controlEmbed], components: [controlButtons] });

            log(`[VOICE] Temp channel created: ${tempChannel.name} by ${member.user.tag}`);
        } catch (err) {
            log(`[VOICE] Error creating temp channel: ${err.message}`);
        }
    }

    // User left a temp channel → delete if empty
    if (oldState.channelId && tempVoiceChannels.has(oldState.channelId)) {
        const channel = oldState.guild.channels.cache.get(oldState.channelId);
        if (channel && channel.members.size === 0) {
            try {
                tempVoiceChannels.delete(channel.id);
                await channel.delete("Sala temporaria vazia");
                log(`[VOICE] Temp channel deleted: ${channel.name}`);
            } catch (err) {
                log(`[VOICE] Error deleting temp channel: ${err.message}`);
            }
        }
    }
});

// ── Voice control button handler (inside interactionCreate) ─────────────────
// We need to add these to the existing interactionCreate handler.
// Since we can't easily split the handler, we add a new one for button prefixes.
client.on("interactionCreate", async interaction => {
    if (!interaction.isButton()) return;
    const id = interaction.customId;

    // ── Voice: Kick ─────────────────────────────────────────────────────
    if (id.startsWith("vc_kick_")) {
        const channelId = id.replace("vc_kick_", "");
        const vcData = tempVoiceChannels.get(channelId);
        if (!vcData || vcData.ownerId !== interaction.user.id) {
            return interaction.reply({ content: "Apenas o dono da sala pode usar isso.", ephemeral: true });
        }

        const channel = interaction.guild.channels.cache.get(channelId);
        if (!channel) return interaction.reply({ content: "Sala nao encontrada.", ephemeral: true });

        const members = channel.members.filter(m => m.id !== interaction.user.id);
        if (members.size === 0) {
            return interaction.reply({ content: "Nao ha outros membros na sala.", ephemeral: true });
        }

        const options = members.map(m => ({
            label: m.displayName,
            value: m.id,
            description: m.user.tag,
        }));

        const { StringSelectMenuBuilder } = require("discord.js");
        const selectMenu = new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(`vc_kick_select_${channelId}`)
                .setPlaceholder("Selecione quem kickar")
                .addOptions(options.slice(0, 25))
        );

        return interaction.reply({ content: "Quem voce quer kickar?", components: [selectMenu], ephemeral: true });
    }

    // ── Voice: Lock ─────────────────────────────────────────────────────
    if (id.startsWith("vc_lock_")) {
        const channelId = id.replace("vc_lock_", "");
        const vcData = tempVoiceChannels.get(channelId);
        if (!vcData || vcData.ownerId !== interaction.user.id) {
            return interaction.reply({ content: "Apenas o dono da sala pode usar isso.", ephemeral: true });
        }

        const channel = interaction.guild.channels.cache.get(channelId);
        if (!channel) return interaction.reply({ content: "Sala nao encontrada.", ephemeral: true });

        await channel.permissionOverwrites.edit(interaction.guild.id, {
            Connect: false,
        });
        return interaction.reply({ content: "🔒 Sala trancada. Ninguem mais pode entrar.", ephemeral: true });
    }

    // ── Voice: Unlock ───────────────────────────────────────────────────
    if (id.startsWith("vc_unlock_")) {
        const channelId = id.replace("vc_unlock_", "");
        const vcData = tempVoiceChannels.get(channelId);
        if (!vcData || vcData.ownerId !== interaction.user.id) {
            return interaction.reply({ content: "Apenas o dono da sala pode usar isso.", ephemeral: true });
        }

        const channel = interaction.guild.channels.cache.get(channelId);
        if (!channel) return interaction.reply({ content: "Sala nao encontrada.", ephemeral: true });

        await channel.permissionOverwrites.edit(interaction.guild.id, {
            Connect: true,
        });
        return interaction.reply({ content: "🔓 Sala destrancada. Todos podem entrar.", ephemeral: true });
    }

    // ── Voice: Limit ────────────────────────────────────────────────────
    if (id.startsWith("vc_limit_")) {
        const channelId = id.replace("vc_limit_", "");
        const vcData = tempVoiceChannels.get(channelId);
        if (!vcData || vcData.ownerId !== interaction.user.id) {
            return interaction.reply({ content: "Apenas o dono da sala pode usar isso.", ephemeral: true });
        }

        const modal = new ModalBuilder()
            .setCustomId(`vc_limit_modal_${channelId}`)
            .setTitle("Limite de Usuarios");

        const limitInput = new TextInputBuilder()
            .setCustomId("vc_limit_value")
            .setLabel("Maximo de usuarios (0 = sem limite)")
            .setPlaceholder("Ex: 5")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(2);

        modal.addComponents(new ActionRowBuilder().addComponents(limitInput));
        return interaction.showModal(modal);
    }
});

// ── Voice: Kick select menu handler ─────────────────────────────────────────
client.on("interactionCreate", async interaction => {
    if (!interaction.isStringSelectMenu()) return;
    const id = interaction.customId;

    if (id.startsWith("vc_kick_select_")) {
        const channelId = id.replace("vc_kick_select_", "");
        const vcData = tempVoiceChannels.get(channelId);
        if (!vcData || vcData.ownerId !== interaction.user.id) {
            return interaction.reply({ content: "Apenas o dono da sala.", ephemeral: true });
        }

        const targetId = interaction.values[0];
        const channel = interaction.guild.channels.cache.get(channelId);
        if (!channel) return interaction.reply({ content: "Sala nao encontrada.", ephemeral: true });

        const targetMember = channel.members.get(targetId);
        if (targetMember) {
            await targetMember.voice.disconnect("Kickado pelo dono da sala");
            return interaction.update({ content: `👢 ${targetMember.displayName} foi kickado da sala.`, components: [] });
        }
        return interaction.update({ content: "Usuario nao esta mais na sala.", components: [] });
    }
});

// ── Voice: Limit modal handler ──────────────────────────────────────────────
client.on("interactionCreate", async interaction => {
    if (!interaction.isModalSubmit()) return;
    const id = interaction.customId;

    if (id.startsWith("vc_limit_modal_")) {
        const channelId = id.replace("vc_limit_modal_", "");
        const vcData = tempVoiceChannels.get(channelId);
        if (!vcData || vcData.ownerId !== interaction.user.id) {
            return interaction.reply({ content: "Apenas o dono da sala.", ephemeral: true });
        }

        const channel = interaction.guild.channels.cache.get(channelId);
        if (!channel) return interaction.reply({ content: "Sala nao encontrada.", ephemeral: true });

        const limitStr = interaction.fields.getTextInputValue("vc_limit_value");
        const limit = parseInt(limitStr, 10);
        if (isNaN(limit) || limit < 0 || limit > 99) {
            return interaction.reply({ content: "Valor invalido. Use 0-99.", ephemeral: true });
        }

        await channel.setUserLimit(limit);
        return interaction.reply({
            content: limit === 0
                ? "👥 Limite removido — sem limite de usuarios."
                : `👥 Limite definido para ${limit} usuarios.`,
            ephemeral: true,
        });
    }
});

// ── Express API ─────────────────────────────────────────────────────────────
const app = express();

app.get("/api/check", async (req, res) => {
    const apiKey = req.headers["x-api-key"];
    if (apiKey !== config.api_key) {
        return res.status(401).json({ error: "unauthorized" });
    }

    const userId = req.query.user_id;
    const hwid = req.query.hwid;

    if (!userId || !hwid) {
        return res.status(400).json({ error: "missing user_id or hwid" });
    }

    try {
        const guild = await client.guilds.fetch(config.guild_id);
        let member;
        try {
            member = await guild.members.fetch(userId);
        } catch (_) {
            log(`[API] ${userId} not in server`);
            await sendLogEmbed(logAuthChannelId, new EmbedBuilder()
                .setTitle("Auth Negado")
                .setColor(0xFF4444)
                .setDescription(`ID ${userId} — nao esta no servidor`)
                .setTimestamp()
            );
            return res.json({ authorized: false, reason: "not_in_server", username: null, role_id: userRoleId });
        }

        const hasRole = member.roles.cache.has(userRoleId);
        if (!hasRole) {
            log(`[API] ${member.user.tag} missing role`);
            await sendLogEmbed(logAuthChannelId, new EmbedBuilder()
                .setTitle("Auth Negado")
                .setColor(0xFF4444)
                .setDescription(`${member.user.tag} (${userId}) — sem cargo`)
                .setTimestamp()
            );
            return res.json({ authorized: false, reason: "missing_role", username: member.user.tag, role_id: userRoleId });
        }

        const existingHwid = hwidBindings.get(userId);
        if (existingHwid && existingHwid !== hwid) {
            log(`[API] ${member.user.tag} HWID mismatch`);
            await sendLogEmbed(logAuthChannelId, new EmbedBuilder()
                .setTitle("Auth Negado — HWID")
                .setColor(0xFF4444)
                .setDescription(`${member.user.tag} (${userId})\nEsperado: ${existingHwid.slice(0, 8)}...\nRecebido: ${hwid.slice(0, 8)}...`)
                .setTimestamp()
            );
            return res.json({ authorized: false, reason: "hwid_mismatch", username: member.user.tag });
        }

        if (!existingHwid) {
            hwidBindings.set(userId, hwid);
            log(`[API] ${member.user.tag} HWID bound: ${hwid.slice(0, 8)}...`);
        }

        log(`[API] ${member.user.tag} authorized`);
        await sendLogEmbed(logAuthChannelId, new EmbedBuilder()
            .setTitle("Auth OK")
            .setColor(0x00FF88)
            .setDescription(`${member.user.tag} (${userId})\nHWID: ${hwid.slice(0, 8)}...`)
            .setTimestamp()
        );

        return res.json({ authorized: true, reason: "ok", username: member.user.tag });

    } catch (err) {
        log(`[API] Error: ${err.message}`);
        return res.status(500).json({ error: "internal_error" });
    }
});

app.get("/api/version", (_req, res) => {
    res.json({
        loader_version: config.loader_version || "1.0.0",
        cheat_version: config.cheat_version || "1.0.0",
        bypass_version: config.bypass_version || "1.0.0",
        loader_url: config.loader_url || "",
        cheat_url: config.cheat_url || "",
        bypass_url: config.bypass_url || "",
    });
});

app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", uptime: process.uptime() });
});

// ── Bot ready ───────────────────────────────────────────────────────────────
client.once("ready", async () => {
    log(`Bot online: ${client.user.tag}`);

    const guilds = client.guilds.cache;
    log(`Bot is in ${guilds.size} guild(s):`);
    guilds.forEach(g => log(`  - ${g.name} (ID: ${g.id})`));

    // Start API
    const server = app.listen(config.api_port, () => {
        log(`API listening on port ${config.api_port}`);
    });
    server.on("error", (err) => {
        if (err.code === "EADDRINUSE") {
            log(`Port ${config.api_port} already in use — retrying in 3s...`);
            setTimeout(() => server.listen(config.api_port), 3000);
        } else {
            log(`API error: ${err.message}`);
        }
    });

    try {
        const guild = await client.guilds.fetch(config.guild_id);
        log(`Target guild: ${guild.name} (${guild.memberCount} membros)`);

        // Check if first run (no channels = needs setup)
        if (config.auto_setup) {
            log("auto_setup enabled — running full server setup...");
            await nukeServer(guild);
            await createRoles(guild);
            await createServerStructure(guild);
            await registerCommands();
            await sendLogEmbed(logAuthChannelId, new EmbedBuilder()
                .setTitle("Bot Iniciado")
                .setColor(0x00FF88)
                .setDescription("Invision Cheats Bot configurado com sucesso.")
                .setTimestamp()
            );
        } else {
            // Find existing resources
            const existingRole = guild.roles.cache.find(r => r.name === config.role_name);
            if (existingRole) userRoleId = existingRole.id;
            const existingAdmin = guild.roles.cache.find(r => r.name === config.admin_role_name);
            if (existingAdmin) adminRoleId = existingAdmin.id;
            const existingLogAuth = guild.channels.cache.find(c => c.name === "logs-auth");
            if (existingLogAuth) logAuthChannelId = existingLogAuth.id;
            const existingLogTicket = guild.channels.cache.find(c => c.name === "logs-tickets");
            if (existingLogTicket) logTicketChannelId = existingLogTicket.id;
            const existingTicketCat = guild.channels.cache.find(c => c.name === "TICKETS" && c.type === ChannelType.GuildCategory);
            if (existingTicketCat) ticketCategoryId = existingTicketCat.id;
            const existingVoiceCat = guild.channels.cache.find(c => c.name === "VOZ" && c.type === ChannelType.GuildCategory);
            if (existingVoiceCat) voiceCategoryId = existingVoiceCat.id;
            const existingHub = guild.channels.cache.find(c => c.name === "➕ Criar Sala" && c.type === ChannelType.GuildVoice);
            if (existingHub) voiceHubId = existingHub.id;

            // Count existing tickets for counter
            if (ticketCategoryId) {
                const tickets = guild.channels.cache.filter(c => c.parentId === ticketCategoryId);
                tickets.forEach(t => {
                    const match = t.name.match(/ticket-(\d+)/);
                    if (match) {
                        const num = parseInt(match[1]);
                        if (num > ticketCounter) ticketCounter = num;
                    }
                });
            }

            await registerCommands();
            log(`Existing setup found: role=${userRoleId}, admin=${adminRoleId}`);
        }
    } catch (err) {
        log(`Guild setup error: ${err.message}`);
        console.error(err);
    }
});

client.login(config.bot_token);
