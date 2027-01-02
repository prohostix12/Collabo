"""Collabo's registered name and office address, for emails and documents the server
sends. The website has the same details in src/utils/company.js; change both together."""
import html

COMPANY_NAME = 'COLLABO E COM LLP'
COMPANY_ADDRESS = ('Ground Floor, Door No. 3100, Ward No. 61, M.G. Road, Ravipuram, Near Manikath Road, '
                   'Kochi, Ernakulam, Kerala 682016, India')
COMPANY_ADDRESS_LINE = f'{COMPANY_NAME}, {COMPANY_ADDRESS}'

# Added to the end of every email.
TEXT_FOOTER = f'\n\n--\n{COMPANY_ADDRESS_LINE}'
HTML_FOOTER = ('<p style="margin:16px 0 0;font-size:11px;line-height:1.5;color:#94A3B8;text-align:center;'
               'font-family:Arial,Helvetica,sans-serif;">'
               f'{html.escape(COMPANY_NAME)}<br>{html.escape(COMPANY_ADDRESS)}</p>')


def with_company_footer(text=None, html_body=None):
    """(text, html) with the company name and address added once at the end."""
    if text is not None and COMPANY_ADDRESS not in text:
        text = text.rstrip() + TEXT_FOOTER
    if html_body and COMPANY_ADDRESS not in html_body:
        i = html_body.lower().rfind('</body>')
        html_body = html_body[:i] + HTML_FOOTER + html_body[i:] if i != -1 else html_body + HTML_FOOTER
    return text, html_body
