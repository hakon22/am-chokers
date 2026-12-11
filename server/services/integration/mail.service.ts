import path from 'node:path';
import { fileURLToPath } from 'node:url';

import _ from 'lodash';
import nodemailer from 'nodemailer';
import sharp from 'sharp';
import { Container, Singleton } from 'typescript-ioc';

import { LoggerService } from '@server/services/app/logger.service';
import { routes } from '@/routes';

const LOGO_FILE_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/images/logo.svg');
const LOGO_CONTENT_ID = 'am-chokers-logo';
const LOGO_DISPLAY_WIDTH_PX = 135;

/**
 * Отправляет админские письма через SMTP
 */
@Singleton
export class MailService {
  private readonly TAG = 'MailService';

  private readonly pageBackground = '#F9FAFC';

  private readonly cardBackground = '#FFFFFF';

  private readonly borderColor = '#CED3DD';

  private readonly textColor = '#363B44';

  private readonly secondaryTextColor = '#69788E';

  private readonly mutedTextColor = '#A1B3CD';

  private readonly navyColor = '#2B3C5F';

  private readonly badgeBackground = '#EAEEF6';

  private readonly loggerService = Container.get(LoggerService);

  private logoPng: Buffer | null = null;

  /**
   * Проверяет SMTP и готовит PNG логотипа для вложения в письма
   */
  public init = async (): Promise<void> => {
    this.warnIfSmtpIsNotConfigured();
    await this.prepareLogo();
  };

  /**
   * Отправляет полное письмо о новом заказе
   * @param messageRu - текст админского уведомления на русском, как для Telegram
   */
  public sendNewOrderAlert = async (messageRu: string | string[]): Promise<void> => {
    const lines = this.splitMessageLines(messageRu);
    const orderUrl = this.findAdminOrderUrl(lines);
    const subject = this.readFirstPlainLine(lines);
    const bodyLines = orderUrl
      ? lines.filter((line) => this.stripHtml(line) !== orderUrl)
      : lines;

    await this.sendLetter({
      subject,
      plainText: this.buildPlainText(lines),
      bodyHtml: this.formatTelegramMessageHtml(bodyLines),
      actionUrl: orderUrl,
      actionLabel: 'Открыть заказ',
    });
  };

  /**
   * Отправляет сервисное письмо о недоступности Telegram
   * @param contextLine - короткая строка, что именно не ушло
   */
  public sendTelegramChannelDownAlert = async (contextLine: string): Promise<void> => {
    const subject = 'Telegram не отвечает';

    await this.sendLetter({
      subject,
      plainText: [subject, contextLine].join('\n'),
      bodyHtml: this.buildServiceBodyHtml(subject, contextLine),
    });
  };

  /**
   * Отправляет сервисное письмо о том, что оператор не принял SMS
   * @param phone - номер получателя SMS
   * @param messageKindLabel - вид сообщения: код подтверждения, пароль или чек
   */
  public sendSmsNotDeliveredAlert = async (phone: string, messageKindLabel: string): Promise<void> => {
    const subject = 'SMS не отправлена';
    const contextLine = `${phone}, ${messageKindLabel}`;

    await this.sendLetter({
      subject,
      plainText: [subject, contextLine].join('\n'),
      bodyHtml: this.buildServiceBodyHtml(subject, contextLine),
    });
  };

  /**
   * Пишет предупреждение, если не заданы переменные SMTP
   */
  private warnIfSmtpIsNotConfigured = (): void => {
    if (this.isSmtpConfigured()) {
      return;
    }

    this.loggerService.warn(
      this.TAG,
      'SMTP не настроен: задайте SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM и ADMIN_ALERT_EMAILS',
    );
  };

  /**
   * Готовит PNG логотипа один раз и кэширует буфер
   */
  private prepareLogo = async (): Promise<void> => {
    if (!_.isNil(this.logoPng)) {
      return;
    }

    try {
      this.logoPng = await sharp(LOGO_FILE_PATH)
        .resize({ height: 96, fit: 'inside' })
        .png()
        .toBuffer();
    } catch (error) {
      this.loggerService.error(this.TAG, 'Не удалось подготовить PNG логотипа для писем', error);
    }
  };

  /**
   * Проверяет, что заданы хост, порт, ящик, пароль и хотя бы один адрес получателя
   * @returns true, если письмо можно отправить
   */
  private isSmtpConfigured = (): boolean => {
    const port = Number(process.env.SMTP_PORT);
    const recipients = this.readAlertRecipients();

    return !_.isEmpty(process.env.SMTP_HOST)
      && Number.isFinite(port)
      && port > 0
      && !_.isEmpty(process.env.SMTP_USER)
      && !_.isEmpty(process.env.SMTP_PASS)
      && !_.isEmpty(process.env.SMTP_FROM)
      && !_.isEmpty(recipients);
  };

  /**
   * Разбирает ADMIN_ALERT_EMAILS в список адресов
   * @returns адреса получателей без пустых значений
   */
  private readAlertRecipients = (): string[] => (process.env.ADMIN_ALERT_EMAILS ?? '')
    .split(',')
    .map((emailAddress) => emailAddress.trim())
    .filter((emailAddress) => !_.isEmpty(emailAddress));

  /**
   * Отправляет HTML-письмо и текстовую копию через SMTP Beget напрямую
   * @param letter - тема, текст, HTML тела и необязательная кнопка
   */
  private sendLetter = async (letter: {
    subject: string;
    plainText: string;
    bodyHtml: string;
    actionUrl?: string;
    actionLabel?: string;
  }): Promise<void> => {
    if (!this.isSmtpConfigured()) {
      throw new Error('SMTP не настроен');
    }

    await this.prepareLogo();

    const { subject, plainText, bodyHtml, actionUrl, actionLabel } = letter;

    const port = Number(process.env.SMTP_PORT);

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    await transporter.sendMail({
      from: `AM Chokers <${process.env.SMTP_FROM}>`,
      to: this.readAlertRecipients(),
      subject,
      text: plainText,
      html: this.buildLetterHtml(bodyHtml, actionUrl, actionLabel),
      attachments: _.isNil(this.logoPng)
        ? []
        : [{
          filename: 'logo.png',
          content: this.logoPng,
          cid: LOGO_CONTENT_ID,
        }],
    });

    this.loggerService.info(this.TAG, `Письмо отправлено: ${subject}`);
  };

  /**
   * Собирает карточку письма в палитре темы v2
   * @param bodyHtml - уже подготовленное HTML-содержимое карточки
   * @param actionUrl - ссылка кнопки, если есть
   * @param actionLabel - подпись кнопки
   * @returns полный HTML письма
   */
  private buildLetterHtml = (bodyHtml: string, actionUrl?: string, actionLabel?: string): string => {
    const productionHost = process.env.NEXT_PUBLIC_PRODUCTION_HOST ?? '';
    const logoHtml = _.isNil(this.logoPng)
      ? ''
      : `<img src="cid:${LOGO_CONTENT_ID}" alt="AM Chokers" width="${LOGO_DISPLAY_WIDTH_PX}" style="display:block;border:0;height:auto;max-width:${LOGO_DISPLAY_WIDTH_PX}px;">`;
    const buttonHtml = this.buildActionButtonHtml(actionUrl, actionLabel);
    const contentBottomPaddingPx = buttonHtml ? 8 : 32;

    return `<!DOCTYPE html>
<html lang="ru">
<body style="margin:0;padding:0;background:${this.pageBackground};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${this.pageBackground};">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:${this.cardBackground};border:1px solid ${this.borderColor};border-radius:8px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 16px;">
              ${logoHtml}
              <div style="margin-top:12px;font-family:Inter,Arial,sans-serif;font-size:10px;line-height:14px;letter-spacing:3px;text-transform:uppercase;color:${this.mutedTextColor};">Авторские украшения</div>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px;">
              <div style="height:2px;background:${this.navyColor};line-height:2px;font-size:0;">&nbsp;</div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px ${contentBottomPaddingPx}px;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:24px;color:${this.textColor};">
              ${bodyHtml}
            </td>
          </tr>
          ${buttonHtml}
          <tr>
            <td bgcolor="${this.navyColor}" style="padding:12px 32px;font-family:Inter,Arial,sans-serif;font-size:13px;line-height:18px;color:${this.cardBackground};">
              AM Chokers<br>
              <a href="${this.escapeHtml(productionHost)}" style="color:${this.badgeBackground};text-decoration:none;">${this.escapeHtml(productionHost)}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  };

  /**
   * Собирает кнопку со ссылкой на заказ
   * @param actionUrl - адрес кнопки
   * @param actionLabel - подпись кнопки
   * @returns HTML строки таблицы или пустая строка
   */
  private buildActionButtonHtml = (actionUrl?: string, actionLabel?: string): string => {
    if (_.isNil(actionUrl) || _.isNil(actionLabel) || _.isEmpty(actionUrl) || _.isEmpty(actionLabel)) {
      return '';
    }

    return `<tr><td style="padding:8px 32px 28px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td bgcolor="${this.navyColor}" style="border-radius:4px;">
                <a href="${this.escapeHtml(actionUrl)}" style="display:inline-block;padding:12px 24px;color:${this.cardBackground};font-family:Inter,Arial,sans-serif;font-size:14px;line-height:20px;text-decoration:none;">${this.escapeHtml(actionLabel)}</a>
              </td>
            </tr>
          </table>
        </td></tr>`;
  };

  /**
   * Собирает заголовок и одну строку контекста сервисного письма
   * @param title - заголовок внутри карточки
   * @param contextLine - что именно не ушло
   * @returns HTML тела
   */
  private buildServiceBodyHtml = (title: string, contextLine: string): string => (
    `<div style="font-size:20px;line-height:28px;color:${this.navyColor};font-weight:600;">${this.escapeHtml(title)}</div>
     <div style="margin-top:12px;color:${this.secondaryTextColor};">${this.escapeHtml(contextLine)}</div>`
  );

  /**
   * Превращает строки Telegram HTML в безопасный HTML письма
   * @param lines - строки сообщения
   * @returns HTML с переносами, жирным текстом и бейджем для code
   */
  private formatTelegramMessageHtml = (lines: string[]): string => {
    const withPlaceholders = lines.join('\n')
      .replace(/<b>/gi, '%%BOLD_OPEN%%')
      .replace(/<\/b>/gi, '%%BOLD_CLOSE%%')
      .replace(/<code>/gi, '%%CODE_OPEN%%')
      .replace(/<\/code>/gi, '%%CODE_CLOSE%%');

    return this.escapeHtml(withPlaceholders)
      .replace(/%%BOLD_OPEN%%/g, '<b>')
      .replace(/%%BOLD_CLOSE%%/g, '</b>')
      .replace(/%%CODE_OPEN%%/g, `<code style="background:${this.badgeBackground};padding:2px 6px;border-radius:4px;font-family:Consolas,monospace;">`)
      .replace(/%%CODE_CLOSE%%/g, '</code>')
      .replace(/\n/g, '<br>');
  };

  /**
   * Собирает текстовую версию письма без HTML-тегов
   * @param lines - строки сообщения
   * @returns текст для клиентов без HTML
   */
  private buildPlainText = (lines: string[]): string => lines
    .map((line) => this.stripHtml(line))
    .join('\n');

  /**
   * Возвращает первую непустую строку без HTML-тегов
   * @param lines - строки сообщения
   * @returns тема письма
   */
  private readFirstPlainLine = (lines: string[]): string => {
    const firstLine = lines
      .map((line) => this.stripHtml(line))
      .find((line) => !_.isEmpty(line));

    return firstLine ?? 'Новый заказ';
  };

  /**
   * Ищет в тексте ссылку на заказ в админке
   * @param lines - строки сообщения
   * @returns абсолютный URL или undefined
   */
  private findAdminOrderUrl = (lines: string[]): string | undefined => {
    const adminOrdersPath = routes.page.admin.allOrders;
    const urls = lines.join('\n').match(/https?:\/\/[^\s<]+/g) ?? [];

    return urls.find((url) => url.includes(adminOrdersPath));
  };

  /**
   * Приводит сообщение к списку строк
   * @param message - строка или массив строк
   * @returns строки сообщения
   */
  private splitMessageLines = (message: string | string[]): string[] => (
    Array.isArray(message) ? message : message.split('\n')
  );

  /**
   * Убирает HTML-теги из строки
   * @param value - исходная строка
   * @returns текст без тегов
   */
  private stripHtml = (value: string): string => value.replace(/<[^>]*>/g, '').trim();

  /**
   * Экранирует спецсимволы HTML
   * @param value - исходная строка
   * @returns безопасная строка для HTML
   */
  private escapeHtml = (value: string): string => value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
