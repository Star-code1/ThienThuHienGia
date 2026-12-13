/**
 * Ban quản trị Thiên Thư Môn = Đương Gia, Đường/ Phó Đường Chủ, Trí Giả Cơ (hoặc Administrator).
 * Dùng chung cho mọi lệnh/nút chỉ dành cho ban quản trị, thay cho quyền Discord (Phó Đường Chủ
 * không có Quản lý Server nên không thể dựa vào quyền đó).
 */
const { PermissionFlagsBits } = require('discord.js');

const STAFF_ROLE_IDS = [
    '1438965974345842768', // Đương Gia
    '1438966724082012290', // Đường/ Phó Đường Chủ
    '1438967478200963237', // Trí Giả Cơ
];
const STAFF_ONLY_MESSAGE = '⛔ Lệnh này chỉ dành cho ban quản trị (Đương Gia, Đường/Phó Đường Chủ, Trí Giả Cơ).';

/**
 * Quyền Discord dùng để ẩn lệnh quản trị khỏi thành viên thường (chỉ ẩn trong giao diện).
 * Việc cho phép thật sự do isStaff quyết định; người có quyền này mà không thuộc 3 role vẫn bị từ chối.
 */
const STAFF_COMMAND_PERMISSION = PermissionFlagsBits.ManageRoles;

function isStaff(interaction) {
    if (interaction?.memberPermissions?.has?.(PermissionFlagsBits.Administrator)) return true;
    const roles = interaction?.member?.roles;
    const has = (id) => (roles?.cache ? roles.cache.has(id) : Array.isArray(roles) && roles.includes(id));
    return STAFF_ROLE_IDS.some(has);
}

/** Trả true nếu được phép; không thì tự trả lời (riêng tư) và trả false. */
async function requireStaff(interaction) {
    if (isStaff(interaction)) return true;
    await interaction.reply({ content: STAFF_ONLY_MESSAGE, flags: 64 });
    return false;
}

module.exports = { STAFF_ROLE_IDS, STAFF_ONLY_MESSAGE, STAFF_COMMAND_PERMISSION, isStaff, requireStaff };
