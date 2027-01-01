// api/github-oauth.js - Edge Function
export const config = {
    runtime: 'edge'
};

const ALLOWED_ORIGINS = [
    'https://blockrhapsody.github.io'
];

function corsHeaders(origin) {
    const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
    return {
        'Access-Control-Allow-Origin': allowOrigin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Content-Type': 'application/json'
    };
}

export default async function handler(req) {
    const origin = req.headers.get('origin') || '';

    if (req.method === 'OPTIONS') {
        return new Response(null, {
            status: 204,
            headers: corsHeaders(origin)
        });
    }

    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: corsHeaders(origin)
        });
    }

    const clientId = process.env.GITHUB_CLIENT_ID;
    const clientSecret = process.env.GITHUB_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
        return new Response(JSON.stringify({ error: 'GitHub OAuth 未配置' }), {
            status: 500,
            headers: corsHeaders(origin)
        });
    }

    try {
        const { code } = await req.json();
        if (!code) {
            return new Response(JSON.stringify({ error: '缺少 code' }), {
                status: 400,
                headers: corsHeaders(origin)
            });
        }

        const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify({
                client_id: clientId,
                client_secret: clientSecret,
                code: code
            })
        });

        const tokenData = await tokenRes.json();

        if (!tokenData.access_token) {
            return new Response(JSON.stringify({
                error: tokenData.error || '换取 access_token 失败',
                error_description: tokenData.error_description || ''
            }), {
                status: 400,
                headers: corsHeaders(origin)
            });
        }

        const userRes = await fetch('https://api.github.com/user', {
            headers: {
                'Authorization': `Bearer ${tokenData.access_token}`,
                'User-Agent': 'BlockRhapsody-Wiki'
            }
        });

        if (!userRes.ok) {
            return new Response(JSON.stringify({ error: '获取 GitHub 用户信息失败' }), {
                status: 502,
                headers: corsHeaders(origin)
            });
        }

        const user = await userRes.json();

        return new Response(JSON.stringify({
            username: user.login,
            avatar_url: user.avatar_url
        }), {
            status: 200,
            headers: corsHeaders(origin)
        });
    } catch (err) {
        return new Response(JSON.stringify({
            error: '服务端异常',
            detail: err && err.message ? err.message : String(err)
        }), {
            status: 500,
            headers: corsHeaders(origin)
        });
    }
}
