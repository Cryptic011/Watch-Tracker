const titleKey=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const yearOf=value=>/^\d{4}/.test(String(value||''))?String(value).slice(0,4):'';
const posterURL=value=>/^\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(String(value||''))?'https://image.tmdb.org/t/p/w500'+value:'';

export async function searchTMDbArtwork(query,request=fetch,token=''){
  const search=String(query||'').trim();
  if(!token||search.length<2)return [];
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
  const get=async path=>{
    const response=await request('https://api.themoviedb.org/3/'+path,{signal:controller.signal,redirect:'error',headers:{Authorization:'Bearer '+token,Accept:'application/json'}});
    if(!response.ok)throw Error('TMDb artwork unavailable');
    return response.json();
  };
  const result=(row,format,imdbId='')=>{
    const title=String(format==='Film'?row?.title||row?.original_title||'':row?.name||row?.original_name||'').trim();
    const image=posterURL(row?.poster_path);
    if(!title||!image||!Number.isSafeInteger(Number(row?.id))||Number(row.id)<=0)return null;
    return {source:'tmdb',externalId:String(row.id),imdbId,title,format,year:yearOf(format==='Film'?row.release_date:row.first_air_date),posterUrl:image};
  };
  try{
    if(/^tt\d{5,12}$/.test(search)){
      const found=await get('find/'+encodeURIComponent(search)+'?external_source=imdb_id');
      return [
        ...(Array.isArray(found.movie_results)?found.movie_results.slice(0,10).map(row=>result(row,'Film',search)):[]),
        ...(Array.isArray(found.tv_results)?found.tv_results.slice(0,10).map(row=>result(row,'Series',search)):[])
      ].filter(Boolean);
    }
    const encoded=encodeURIComponent(search);
    const [movies,series]=await Promise.all([
      get('search/movie?query='+encoded+'&include_adult=false&language=en-GB'),
      get('search/tv?query='+encoded+'&include_adult=false&language=en-GB')
    ]);
    return [
      ...(Array.isArray(movies.results)?movies.results.slice(0,10).map(row=>result(row,'Film')):[]),
      ...(Array.isArray(series.results)?series.results.slice(0,10).map(row=>result(row,'Series')):[])
    ].filter(Boolean);
  }catch{return [];}finally{clearTimeout(timer);controller.abort();}
}
