// Buying an AI tool follows its admin catalog status; the two business cards can be hidden alone, and hiding the shared
// "enterprise-ai" row still hides both (the stricter status wins).
import { isPurchasable, toolCatalogStatus } from '../toolCatalogStatus';

const catalog = (...rows: { slug: string; status: string }[]) => ({ tools: rows });

describe('toolCatalogStatus', () => {
  it('a hidden "ai-agents" row hides only that card; the chatbot builder stays on sale', () => {
    const content = catalog({ slug: 'enterprise-ai', status: 'ACTIVE' }, { slug: 'ai-agents', status: 'DISABLED' }, { slug: 'chatbot-builder', status: 'ACTIVE' });
    expect(toolCatalogStatus(content, 'ai-agents')).toBe('DISABLED');
    expect(toolCatalogStatus(content, 'chatbot-builder')).toBe('ACTIVE');
    expect(isPurchasable(toolCatalogStatus(content, 'ai-agents'), false)).toBe(false);
    expect(isPurchasable(toolCatalogStatus(content, 'chatbot-builder'), false)).toBe(true);
  });

  it('hiding the shared "enterprise-ai" row still hides both cards (as before), even when their own rows say ACTIVE', () => {
    const content = catalog({ slug: 'enterprise-ai', status: 'DISABLED' }, { slug: 'ai-agents', status: 'ACTIVE' });
    expect(toolCatalogStatus(content, 'ai-agents')).toBe('DISABLED');
    expect(toolCatalogStatus(content, 'chatbot-builder')).toBe('DISABLED');
  });

  it('other tools read only their own row; no row or a broken status means no restriction', () => {
    const content = catalog({ slug: 'enterprise-ai', status: 'DISABLED' }, { slug: 'design-studio', status: 'COMING_SOON' }, { slug: 'cnc-dxf', status: 'toString' });
    expect(toolCatalogStatus(content, 'design-studio')).toBe('COMING_SOON');
    expect(toolCatalogStatus(content, 'cnc-dxf')).toBeNull();
    expect(toolCatalogStatus(content, 'code-studio')).toBeNull();
    expect(toolCatalogStatus(null, 'ai-agents')).toBeNull();
    expect(toolCatalogStatus({ tools: 'x' }, 'ai-agents')).toBeNull();
    expect(toolCatalogStatus(catalog({ slug: 'toString', status: 'DISABLED' }), 'constructor')).toBeNull();
  });

  it('draft (admin only) can be bought by admins only; coming soon and hidden by nobody', () => {
    expect(isPurchasable('ADMIN_ONLY', true)).toBe(true);
    expect(isPurchasable('ADMIN_ONLY', false)).toBe(false);
    expect(isPurchasable('COMING_SOON', true)).toBe(false);
    expect(isPurchasable('DISABLED', true)).toBe(false);
    expect(isPurchasable(null, false)).toBe(true);
    expect(isPurchasable('ACTIVE', false)).toBe(true);
  });
});
