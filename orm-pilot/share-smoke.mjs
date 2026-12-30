import assert from 'node:assert/strict'

export async function shareSmoke(api, checkId) {
    const path = 'share/checks/' + checkId + '/share'
    const missingId = '000000000000000000000000'
    await api('share/checks/' + missingId + '/share', 404, { method: 'POST' })

    const { shareTokenId, token, shareUrl } = await api(path, 200, { method: 'POST' })
    assert.match(shareTokenId, /^[a-f0-9]{24}$/)
    assert.ok(token, 'The new link has a token')
    const url = new URL(shareUrl, 'http://127.0.0.1')
    assert.equal(url.searchParams.get('checkId'), checkId)
    assert.ok(url.searchParams.get('share') === token, 'The link carries the issued token')

    const listIds = async () => (await api(path, 200)).results.map(row => row._id)
    const validate = id => api('share/checks/' + id + '/share/validate?' + new URLSearchParams({ token }), 200)
    assert.deepEqual(await listIds(), [shareTokenId])
    assert.deepEqual(await validate(checkId), { valid: true })
    assert.deepEqual(await validate(missingId), { valid: false })

    // A conflicting filter distinguishes the share read path from ordinary guest access.
    const shared = await api('checks?' + new URLSearchParams({ filter: JSON.stringify({ _id: missingId }) }), 200, {
        headers: { 'x-share-token': token },
    })
    assert.equal(shared.totalResults, 1)
    assert.deepEqual(shared.results.map(row => row._id), [checkId])

    assert.deepEqual(await api('share/' + shareTokenId, 200, { method: 'DELETE' }), { success: true })
    assert.deepEqual(await listIds(), [])
    assert.deepEqual(await validate(checkId), { valid: false })
}
