import Link from "next/link"
import { BlogFooter, BlogHeader } from "@/BlogChrome"
import { getBlogTags } from "@/blogData.server"

export default async function BlogTagsPage() {
  const tags = await getBlogTags()

  return (
    <div className="blog-site">
      <BlogHeader />
      <main className="blog-container">
        <header className="blog-intro"><p className="blog-kicker">INDEX</p><h1>标签</h1><p>按主题浏览所有公开文章。</p></header>
        {tags.status !== "ready" ? (
          <div className="blog-empty" role="status">
            博客索引缺失或无法读取，标签列表暂不可用。请在项目根目录运行 <code>npm.cmd run sync</code> 后刷新页面。
          </div>
        ) : tags.tags.length === 0 ? (
          <div className="blog-empty">
            {tags.postCount === 0 ? "暂时还没有公开文章，因此暂无标签。" : "当前公开文章还没有设置标签。"}
          </div>
        ) : (
          <div className="tag-index">
            {tags.tags.map(({ name, posts }) => (
              <section id={`tag-${encodeURIComponent(name)}`} key={name}>
                <h2>{name}<small>{posts.length} 篇</small></h2>
                {posts.map((post) => <Link href={`/${encodeURIComponent(post.slug)}`} key={post.slug}>{post.title}<time>{post.date}</time></Link>)}
              </section>
            ))}
          </div>
        )}
      </main>
      <BlogFooter />
    </div>
  )
}
